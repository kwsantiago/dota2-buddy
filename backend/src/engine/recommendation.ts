import {
  KIT_COUNTERS,
  MATCHUP_SAMPLE_FLOOR,
  hasShape,
  shapeFor,
  type HeroShape,
} from "../data/hero_shape.js";
import { fitCounterModel, type CounterModel } from "./calibration.js";
import {
  DEFAULT_FACTORS,
  type DraftState,
  type Hero,
  type HeroMetaTable,
  type MatchupTable,
  type PlayerProfile,
  type Recommendation,
  type ScoreFactors,
} from "../types.js";

const WEIGHTS = {
  lane: 0.22,
  scale: 0.22,
  impact: 0.22,
  counter: 0.20,
  synergy: 0.08,
  meta: 0.06,
} as const;

const POOL_STARS = 3;

// A lane matchup lasts ten minutes; the rest you only meet in fights.
const LANE_OPPONENTS: Record<number, number[]> = {
  1: [3, 4],
  2: [2],
  3: [1, 5],
  4: [1, 5],
  5: [3, 4],
};
const LANE_WEIGHT = 2;

interface Inputs {
  heroes: Hero[];
  matchups: MatchupTable;
  meta: HeroMetaTable;
  profile: PlayerProfile | null;
  draft: DraftState;
  shape?: Record<number, HeroShape>;
  kit?: Record<number, Record<number, number>>;
}

// reloadDynamicData swaps the tables wholesale rather than mutating them.
const modelCache = new WeakMap<object, CounterModel>();

function counterModel(
  matchups: MatchupTable,
  meta: HeroMetaTable
): CounterModel {
  const cached = modelCache.get(matchups);
  if (cached) return cached;
  const model = fitCounterModel(matchups, meta);
  modelCache.set(matchups, model);
  return model;
}

export function recommend(inputs: Inputs, limit = 8): Recommendation[] {
  const { heroes, matchups, meta, profile, draft, shape, kit } = inputs;
  const heroById = new Map(heroes.map((h) => [h.id, h]));
  const model = counterModel(matchups, meta);

  const used = new Set<number>([
    ...draft.allyPicks,
    ...draft.enemyPicks,
    ...draft.bans,
  ]);

  const available = heroes.filter((h) => !used.has(h.id));
  const rolePool = available.filter((h) => h.positions.includes(draft.yourRole));
  let pool = rolePool.length > 0 ? rolePool : available;
  if (draft.poolOnly) {
    pool = pool.filter(
      (hero) => (profile?.heroComfort?.[hero.id]?.comfortLevel ?? 0) >= POOL_STARS
    );
  }

  const enemies = draft.enemyPicks
    .map((id) => heroById.get(id))
    .filter((h): h is Hero => Boolean(h));
  const allyHeroes = draft.allyPicks
    .map((id) => heroById.get(id))
    .filter((h): h is Hero => Boolean(h));
  const allyRoles = new Set(allyHeroes.flatMap((h) => h.roles));

  const recs: Recommendation[] = [];

  for (const hero of pool) {
    const counterScore = scoreCounter(
      hero,
      enemies,
      draft.yourRole,
      matchups,
      meta,
      model,
      kit ?? KIT_COUNTERS
    );
    const synergyScore = scoreSynergy(
      hero,
      allyHeroes,
      allyRoles,
      draft.yourRole
    );
    const metaScore = scoreMeta(hero.id, meta);
    const noted = hasShape(hero.id, shape);
    const picked = shapeFor(hero.id, shape);
    const factors = resolveFactors(draft.factors);

    const parts: Array<[number, number]> = [];
    if (factors.lane && noted) parts.push([picked.lane, WEIGHTS.lane]);
    if (factors.scale && noted) parts.push([picked.scale, WEIGHTS.scale]);
    if (factors.impact && noted) parts.push([picked.impact, WEIGHTS.impact]);
    if (factors.counter) parts.push([counterScore, WEIGHTS.counter]);
    if (factors.synergy) parts.push([synergyScore, WEIGHTS.synergy]);
    if (factors.meta) parts.push([metaScore, WEIGHTS.meta]);
    const weight = parts.reduce((sum, part) => sum + part[1], 0);
    const total =
      weight === 0
        ? 50
        : parts.reduce((sum, part) => sum + part[0] * part[1], 0) / weight;

    recs.push({
      heroId: hero.id,
      totalScore: round1(total),
      breakdown: {
        laneScore: noted ? picked.lane : null,
        scaleScore: noted ? picked.scale : null,
        impactScore: noted ? picked.impact : null,
        counterScore: round1(counterScore),
        synergyScore: round1(synergyScore),
        metaScore: round1(metaScore),
      },
      suggestedPosition: pickBestPositionForRole(hero, draft.yourRole),
    });
  }

  recs.sort((a, b) => b.totalScore - a.totalScore);
  return recs.slice(0, limit);
}

function resolveFactors(factors: ScoreFactors | undefined): ScoreFactors {
  return { ...DEFAULT_FACTORS, ...factors };
}

function pickBestPositionForRole(hero: Hero, role: number): number {
  if (hero.positions.includes(role)) return role;
  return hero.positions[0] ?? role;
}

// Only the part of the matchup the hero's own strength does not explain.
function scoreCounter(
  hero: Hero,
  enemies: Hero[],
  yourRole: number,
  matchups: MatchupTable,
  meta: HeroMetaTable,
  model: CounterModel,
  kit: Record<number, Record<number, number>>
): number {
  if (enemies.length === 0) return 50;

  const row = matchups[hero.id];
  const own = meta[hero.id];
  if (!row || !own) return 50;

  const laneOpponents = LANE_OPPONENTS[yourRole] ?? [];
  let weighted = 0;
  let totalWeight = 0;

  for (const enemy of enemies) {
    const m = row[enemy.id];
    const known = kit[hero.id]?.[enemy.id];
    const trusted = m && m.gamesPlayed >= MATCHUP_SAMPLE_FLOOR;
    const lanes = enemy.positions.some((p) => laneOpponents.includes(p));
    const weight = lanes ? LANE_WEIGHT : 1;

    if (trusted) {
      const other = meta[enemy.id];
      if (!other || m.gamesPlayed <= 0) continue;
      const expected = 0.5 + model.beta * (own.winRate - other.winRate);
      const residual = m.winRate - expected;
      const confidence = m.gamesPlayed / (m.gamesPlayed + model.prior);
      weighted += residual * confidence * weight;
      totalWeight += weight;
      continue;
    }

    if (known == null) continue;
    // Same units as the returned score, so a kit value of 80 is a real counter.
    weighted += ((known - 50) / (100 * model.scale)) * weight;
    totalWeight += weight;
  }

  if (totalWeight === 0) return 50;
  const edge = weighted / totalWeight;
  return clamp(50 + edge * 100 * model.scale);
}

// Rewards heroes whose roles fill gaps in the ally team and penalizes stacking
// another carry on a team that already has one.
function scoreSynergy(
  hero: Hero,
  allies: Hero[],
  allyRoles: Set<string>,
  yourRole: number
): number {
  if (allies.length === 0) return 50;

  let score = 50;

  const KEY_ROLES = ["Initiator", "Disabler", "Durable", "Nuker", "Support"];
  for (const role of KEY_ROLES) {
    if (!allyRoles.has(role) && hero.roles.includes(role)) {
      score += 6;
    }
  }

  if (allyRoles.has("Carry") && hero.roles.includes("Carry")) {
    score -= 18;
  }

  if (yourRole === 3 || yourRole === 4) {
    const hasMobileCarry = allies.some(
      (a) =>
        a.positions[0] === 1 &&
        (a.roles.includes("Escape") || a.roles.includes("Nuker"))
    );
    if (hasMobileCarry && hero.roles.includes("Initiator")) {
      score += 5;
    }
  }

  if (yourRole === 5 && allies.some((a) => a.roles.includes("Carry"))) {
    if (hero.roles.includes("Disabler") || hero.roles.includes("Nuker")) {
      score += 5;
    }
  }

  return clamp(score);
}

function scoreMeta(heroId: number, meta: HeroMetaTable): number {
  const m = meta[heroId];
  if (!m) return 50;
  return clamp(((m.winRate - 0.5) * 5 + 0.5) * 100);
}

function clamp(v: number): number {
  return Math.max(0, Math.min(100, v));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

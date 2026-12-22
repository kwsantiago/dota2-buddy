import {
  KIT_COUNTERS,
  MATCHUP_SAMPLE_FLOOR,
  hasShape,
  roleShape,
  roleWinRate,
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
  type RoleScore,
  type ScoreFactors,
} from "../types.js";

const POOL_STARS = 3;
// 50 is the middle. A check under it is a miss, and a miss does not stay on top.
const PASS = 50;
// 70 is a strong check. Smash ranks a strong lane, then scale, then impact.
const STRONG = 70;

// A lane matchup lasts ten minutes; the rest you only meet in fights.
const LANE_OPPONENTS: Record<number, number[]> = {
  1: [3, 4],
  2: [2],
  3: [1, 5],
  4: [1, 5],
  5: [3, 4],
};
const LANE_WEIGHT = 2;
// A carry under this share of Crusader-Archon safelane games is left out of the hidden-carry mix.
const CARRY_SHARE_FLOOR = 0.01;

interface WeightedHero {
  hero: Hero;
  weight: number;
}

interface Inputs {
  heroes: Hero[];
  matchups: MatchupTable;
  meta: HeroMetaTable;
  profile: PlayerProfile | null;
  draft: DraftState;
  shape?: Record<number, HeroShape>;
  roleWins?: Record<number, { rate: number; games: number }>;
  kit?: Record<number, Record<number, number>>;
  carryPrior?: Record<number, number>;
  carryGames?: Record<number, number>;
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

export function recommend(inputs: Inputs, limit = 0): Recommendation[] {
  const { heroes, matchups, meta, profile, draft, shape, roleWins, kit } = inputs;
  const heroById = new Map(heroes.map((h) => [h.id, h]));
  const model = counterModel(matchups, meta);

  const used = new Set<number>([
    ...draft.allyPicks,
    ...draft.enemyPicks,
    ...draft.bans,
  ]);

  const available = heroes.filter((h) => !used.has(h.id));
  // Every available hero is scored against this draft. The score decides the order.
  let pool = available;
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
  const unseenCarries = unseenCarryWeights(
    draft.yourRole,
    enemies,
    heroes,
    used,
    inputs.carryPrior ?? {},
    inputs.carryGames ?? {}
  );

  const recs: Recommendation[] = [];
  const gamesByHero = new Map<number, number>();
  const rateByHero = new Map<number, number>();
  const draftFactors = resolveFactors(draft.factors);

  for (const hero of pool) {
    const factors = draftFactors;
    const drafted = factors.counter && enemies.length > 0;
    const metaScore = scoreMeta(hero.id, meta);
    const scored =
      draft.yourRole === 0 && shape === undefined
        ? scoreAllRoles(hero, enemies, unseenCarries, allyHeroes, allyRoles, matchups, meta, model, kit ?? KIT_COUNTERS, factors, drafted, metaScore, roleWins)
        : [
            scoreRole(
              hero,
              draft.yourRole === 0 ? (hero.positions[0] ?? 0) : draft.yourRole,
              enemies,
              unseenCarries,
              allyHeroes,
              allyRoles,
              matchups,
              meta,
              model,
              kit ?? KIT_COUNTERS,
              factors,
              drafted,
              metaScore,
              shape,
              roleWins
            ),
          ];
    const best = scored.reduce((lead, row) => (betterRole(row, lead) ? row : lead));
    gamesByHero.set(hero.id, best.games);
    rateByHero.set(hero.id, best.rate);
    recs.push({
      heroId: hero.id,
      totalScore: best.totalScore,
      winRate: best.rate >= 0 ? best.rate : null,
      breakdown: best.breakdown,
      suggestedPosition:
        draft.yourRole === 0 ? best.role : pickBestPositionForRole(hero, draft.yourRole),
      ...(draft.yourRole === 0 && shape === undefined
        ? {
            roleScores: scored.map(({ role, totalScore, rate, breakdown }) => ({
              role,
              totalScore,
              winRate: rate >= 0 ? rate : null,
              breakdown,
            })),
          }
        : {}),
    });
  }

  recs.sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      (rateByHero.get(b.heroId) ?? -1) - (rateByHero.get(a.heroId) ?? -1) ||
      (gamesByHero.get(b.heroId) ?? 0) - (gamesByHero.get(a.heroId) ?? 0) ||
      a.heroId - b.heroId
  );
  if (limit <= 0) return recs;
  return recs.filter((rec, index) => index < limit || clearsPick(rec));
}

function clearsPick(rec: Recommendation): boolean {
  const score = rec.breakdown;
  return (
    (score.laneScore ?? 0) >= PASS &&
    (score.scaleScore ?? 0) >= PASS &&
    (score.impactScore ?? 0) >= PASS &&
    (rec.winRate ?? 0) >= 0.5
  );
}

// Average win rate against the drafted enemies. A thin sample counts as an even
// game when other enemies are known, and as no result when it is the only one.
function draftWinRate(
  heroId: number,
  enemies: Hero[],
  matchups: MatchupTable,
  unseenCarries: WeightedHero[] = []
): { rate: number; games: number } | null {
  let sum = 0;
  let games = 0;
  let known = 0;
  const slots = enemies.length + (unseenCarries.length > 0 ? 1 : 0);
  for (const enemy of enemies) {
    const row = matchups[heroId]?.[enemy.id];
    if (row && row.gamesPlayed >= MATCHUP_SAMPLE_FLOOR) {
      sum += row.winRate;
      games += row.gamesPlayed;
      known += 1;
    } else if (slots > 1) {
      sum += 0.5;
    }
  }
  if (unseenCarries.length > 0) {
    let priorRate = 0;
    let priorKnown = 0;
    for (const carry of unseenCarries) {
      const row = matchups[heroId]?.[carry.hero.id];
      if (row && row.gamesPlayed >= MATCHUP_SAMPLE_FLOOR) {
        priorRate += row.winRate * carry.weight;
        priorKnown += carry.weight;
        games += row.gamesPlayed;
      }
    }
    if (priorKnown > 0) {
      sum += priorRate + 0.5 * (1 - priorKnown);
      known += 1;
    } else if (slots > 1) {
      sum += 0.5;
    }
  }
  if (known === 0) return null;
  return { rate: sum / slots, games };
}

function resolveFactors(factors: ScoreFactors | undefined): ScoreFactors {
  return { ...DEFAULT_FACTORS, ...factors };
}

function rolesForHero(hero: Hero): number[] {
  const roles = new Set(hero.positions.filter((role) => role >= 1 && role <= 5));
  for (const role of [1, 2, 3, 4, 5]) {
    if (roleShape(hero.id, role)) roles.add(role);
  }
  return [...roles].sort((a, b) => a - b);
}

function scoreAllRoles(
  hero: Hero,
  enemies: Hero[],
  unseenCarries: WeightedHero[],
  allyHeroes: Hero[],
  allyRoles: Set<string>,
  matchups: MatchupTable,
  meta: HeroMetaTable,
  model: CounterModel,
  kit: Record<number, Record<number, number>>,
  factors: ScoreFactors,
  drafted: boolean,
  metaScore: number,
  roleWins: Inputs["roleWins"]
): Array<RoleScore & { games: number; rate: number; roleRate: number; roleGames: number }> {
  const roles = rolesForHero(hero);
  const scored = (roles.length > 0 ? roles : [hero.positions[0] ?? 0]).map((role) =>
    scoreRole(
      hero,
      role,
      enemies,
      unseenCarries,
      allyHeroes,
      allyRoles,
      matchups,
      meta,
      model,
      kit,
      factors,
      drafted,
      metaScore,
      undefined,
      roleWins
    )
  );
  return scored;
}

function scoreRole(
  hero: Hero,
  role: number,
  enemies: Hero[],
  unseenCarries: WeightedHero[],
  allyHeroes: Hero[],
  allyRoles: Set<string>,
  matchups: MatchupTable,
  meta: HeroMetaTable,
  model: CounterModel,
  kit: Record<number, Record<number, number>>,
  factors: ScoreFactors,
  drafted: boolean,
  metaScore: number,
  shape: Record<number, HeroShape> | undefined,
  roleWins: Inputs["roleWins"]
): RoleScore & { games: number; rate: number; roleRate: number; roleGames: number } {
  const counterScore = scoreCounter(hero, enemies, unseenCarries, role, matchups, meta, model, kit);
  const synergyScore = scoreSynergy(hero, allyHeroes, allyRoles, role);
  // A passed-in table is a test. Live drafts use this role's games.
  // A thin role sample falls back to the hero's overall games, not a zero.
  // No games in the queued role is still a miss, so that hero cannot lead.
  const roleMeasured = shape === undefined ? roleShape(hero.id, role) : undefined;
  const measured =
    shape !== undefined
      ? hasShape(hero.id, shape)
        ? shapeFor(hero.id, shape)
        : null
      : roleMeasured ??
        (hasShape(hero.id) ? shapeFor(hero.id) : { lane: 0, scale: 0, impact: 0 });
  const noted = measured != null;
  const roleSample = shape !== undefined || roleMeasured != null;
  const shapeChecks: number[] = [];
  if (factors.lane && noted) shapeChecks.push(measured.lane);
  if (factors.scale && noted) shapeChecks.push(measured.scale);
  if (factors.impact && noted) shapeChecks.push(measured.impact);
  const roleRecord =
    shape === undefined
      ? roleWinRate(hero.id, role)
      : roleWins
        ? (roleWins[hero.id] ?? null)
        : null;
  const record = drafted ? draftWinRate(hero.id, enemies, matchups, unseenCarries) : roleRecord;
  const weakest = shapeChecks.length > 0 ? Math.min(...shapeChecks) : PASS;
  // A hero has to clear lane, scale, and impact, and win at least half the
  // games. Clearers then rank by a strong lane, then scale, then impact, then
  // the matchup. Ally fit breaks a remaining tie. A miss stays under 50 so it
  // cannot lead. A hero with no note still uses the old blend.
  const shapePass = roleSample && shapeChecks.every((score) => score >= PASS);
  const orderByWinRate = drafted || shape === undefined || roleWins != null;
  const shapeAverage =
    shapeChecks.length > 0
      ? shapeChecks.reduce((sum, score) => sum + score, 0) / shapeChecks.length
      : null;
  const winScore = record ? record.rate * 100 : null;
  const useSynergy = factors.synergy && allyHeroes.length > 0;
  const parts: Array<{ weight: number; value: number }> = [];
  if (winScore != null) {
    parts.push({
      weight: drafted ? (useSynergy ? 0.4 : 0.5) : useSynergy ? 0.5 : 0.6,
      value: winScore,
    });
  }
  if (shapeAverage != null) {
    parts.push({
      weight: drafted ? (useSynergy ? 0.2 : 0.25) : useSynergy ? 0.3 : 0.4,
      value: shapeAverage,
    });
  }
  if (drafted) parts.push({ weight: useSynergy ? 0.2 : 0.25, value: counterScore });
  if (useSynergy) parts.push({ weight: 0.2, value: synergyScore });
  const weight = parts.reduce((sum, part) => sum + part.weight, 0);
  const blend =
    weight > 0 ? parts.reduce((sum, part) => sum + part.weight * part.value, 0) / weight : 0;
  const total = !orderByWinRate
    ? weakest
    : shapePass && record
      ? record.rate < 0.5
        ? Math.min(record.rate * 100, PASS - 0.1)
        : noted
          ? smashScore(
              factors.lane ? measured.lane : null,
              factors.scale ? measured.scale : null,
              factors.impact ? measured.impact : null,
              drafted,
              counterScore,
              synergyScore,
              useSynergy,
              record.rate,
              factors
            )
          : blend
      : !roleSample
        ? Math.min(
            shapeChecks.length > 0 ? weakest : 0,
            record && record.rate >= 0 ? record.rate * 100 : PASS - 0.1,
            PASS - 0.1
          )
        : shapeChecks.length > 0
          ? Math.min(weakest, PASS - 0.1)
          : 0;
  return {
    role,
    totalScore:
      orderByWinRate && noted && shapePass && record && record.rate >= 0.5
        ? round6(total)
        : round1(total),
    winRate: record && record.rate >= 0 ? record.rate : null,
    games: record?.games ?? 0,
    rate: record?.rate ?? -1,
    roleRate: roleRecord?.rate ?? -1,
    roleGames: roleRecord?.games ?? 0,
    breakdown: {
      laneScore: noted ? measured.lane : null,
      scaleScore: noted ? measured.scale : null,
      impactScore: noted ? measured.impact : null,
      counterScore: round1(counterScore),
      synergyScore: round1(synergyScore),
      metaScore: round1(metaScore),
    },
  };
}

function betterRole(
  row: { totalScore: number; roleRate: number; roleGames: number; role: number },
  lead: { totalScore: number; roleRate: number; roleGames: number; role: number }
): boolean {
  return (
    row.totalScore > lead.totalScore ||
    (row.totalScore === lead.totalScore && row.roleRate > lead.roleRate) ||
    (row.totalScore === lead.totalScore &&
      row.roleRate === lead.roleRate &&
      row.roleGames > lead.roleGames) ||
    (row.totalScore === lead.totalScore &&
      row.roleRate === lead.roleRate &&
      row.roleGames === lead.roleGames &&
      row.role < lead.role)
  );
}

function pickBestPositionForRole(hero: Hero, role: number): number {
  if (role >= 1 && role <= 5) return role;
  return hero.positions[0] ?? role;
}

// Only the part of the matchup the hero's own strength does not explain.
function scoreCounter(
  hero: Hero,
  enemies: Hero[],
  unseenCarries: WeightedHero[],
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
    const edge = matchupEdge(enemy.id, m, known, trusted, own, meta, model);
    if (edge == null) continue;
    weighted += edge * weight;
    totalWeight += weight;
  }

  if (unseenCarries.length > 0) {
    let priorEdge = 0;
    let priorWeight = 0;
    for (const carry of unseenCarries) {
      const m = row[carry.hero.id];
      const known = kit[hero.id]?.[carry.hero.id];
      const trusted = Boolean(m && m.gamesPlayed >= MATCHUP_SAMPLE_FLOOR);
      const edge = matchupEdge(carry.hero.id, m, known, trusted, own, meta, model);
      if (edge == null) continue;
      priorEdge += edge * carry.weight;
      priorWeight += carry.weight;
    }
    if (priorWeight > 0) {
      weighted += (priorEdge / priorWeight) * LANE_WEIGHT;
      totalWeight += LANE_WEIGHT;
    }
  }

  if (totalWeight === 0) return 50;
  const edge = weighted / totalWeight;
  return clamp(50 + edge * 100 * model.scale);
}

function matchupEdge(
  enemyId: number,
  matchup: { gamesPlayed: number; winRate: number } | undefined,
  kitScore: number | undefined,
  trusted: boolean,
  own: { winRate: number },
  meta: HeroMetaTable,
  model: CounterModel
): number | null {
  if (trusted && matchup) {
    const other = meta[enemyId];
    if (!other || matchup.gamesPlayed <= 0) return null;
    const expected = 0.5 + model.beta * (own.winRate - other.winRate);
    const residual = matchup.winRate - expected;
    const confidence = matchup.gamesPlayed / (matchup.gamesPlayed + model.prior);
    return residual * confidence;
  }
  if (kitScore == null) return null;
  // Same units as the returned score, so a kit value of 80 is a real counter.
  return (kitScore - 50) / (100 * model.scale);
}

function unseenCarryWeights(
  yourRole: number,
  enemies: Hero[],
  heroes: Hero[],
  used: Set<number>,
  prior: Record<number, number>,
  games: Record<number, number>
): WeightedHero[] {
  if (yourRole !== 3 && yourRole !== 4) return [];
  if (enemies.length === 0 || enemies.length >= 5) return [];
  const total = Object.values(prior).reduce((sum, count) => sum + count, 0);
  if (total <= 0) return [];
  if (enemies.some((enemy) => isLikelyCarry(enemy, prior, games))) return [];

  const open: WeightedHero[] = [];
  let sum = 0;
  for (const hero of heroes) {
    if (used.has(hero.id)) continue;
    const count = prior[hero.id] ?? 0;
    if (count / total < CARRY_SHARE_FLOOR) continue;
    open.push({ hero, weight: count });
    sum += count;
  }
  if (sum <= 0) return [];
  return open.map((row) => ({ hero: row.hero, weight: row.weight / sum }));
}

function isLikelyCarry(
  hero: Hero,
  prior: Record<number, number>,
  games: Record<number, number>
): boolean {
  const played = games[hero.id] ?? 0;
  if (played > 0) return (prior[hero.id] ?? 0) / played >= 0.5;
  return hero.positions[0] === 1;
}

// Rewards heroes whose roles fill gaps in the ally team. A second carry is a
// problem on safelane. Offlane cores tagged Carry are not a second carry.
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

  if (yourRole === 1 && allyRoles.has("Carry") && hero.roles.includes("Carry")) {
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

  const hasFront = allies.some((ally) => ally.roles.includes("Durable"));
  const soft = allies.filter((ally) => !ally.roles.includes("Durable")).length;
  if (!hasFront && hero.roles.includes("Durable")) score += 12;
  if (soft >= 2 && hero.roles.includes("Durable")) score += 6;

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

function checkTier(score: number): number {
  if (score >= STRONG) return 2;
  if (score >= PASS) return 1;
  return 0;
}

function smashScore(
  lane: number | null,
  scale: number | null,
  impact: number | null,
  drafted: boolean,
  counterScore: number,
  synergyScore: number,
  useSynergy: boolean,
  winRate: number,
  factors: ScoreFactors
): number {
  let score = PASS;
  if (lane != null) score += checkTier(lane) * 12;
  if (scale != null) score += checkTier(scale) * 4;
  if (impact != null) score += checkTier(impact) * 1.2;
  if (drafted && factors.counter) score += counterScore / 100;
  if (useSynergy) score += synergyScore / 10000;
  else if (!(drafted && factors.counter) && factors.winRate) score += winRate;
  if (factors.winRate) score += winRate / 10000;
  if (lane != null) score += lane / 1_000_000;
  if (scale != null) score += scale / 100_000_000;
  if (impact != null) score += impact / 10_000_000_000;
  return score;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

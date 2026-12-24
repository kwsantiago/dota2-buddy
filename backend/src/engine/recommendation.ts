import {
  MATCHUP_SAMPLE_FLOOR,
  activeShape,
  roleShape,
  roleWinRate,
  type HeroShape,
} from "../data/hero_shape.js";
import { fitCounterModel, type CounterModel } from "./calibration.js";
import type { LaneTable } from "./lanes.js";
import { roleFit, type ItemShares } from "./role_fit.js";
import {
  LANE_OPPONENTS,
  ROLES,
  enemyRoles,
  hiddenChances,
  pickLift,
  type EnemyRoles,
  type RolePrior,
} from "./opponents.js";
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
  type ScorePoints,
} from "../types.js";

// Every part is in win chance points, so the parts add up. Backtested on ranked
// Crusader and Archon drafts: hero strength and the enemy matchups each earn a
// weight of about 1. Hero strength is off by default, because the same few heroes
// have it in every game and the draft should decide the order.

const POOL_STARS = 3;
// Even games added to a role win rate. A rare pick is mostly played by its
// specialists, so a few hundred games say little about you on it.
const ROLE_PRIOR_GAMES = 1000;
// Points lost at the bottom of the scale. A weakness counts against a hero, but a
// strength adds nothing, or the same all-round heroes would lead every draft.
const SHAPE_POINTS = { lane: 2.4, scale: 1.6, impact: 1.6 };
// Points per net lane won in 100. Matchups show about 0.024, part of which the counter
// score already holds. This is a little more on purpose, to favor strong laning.
const LANE_POINTS = 0.04;
const TAG_SYNERGY_POINTS = 1.5;
// Rarely or never played in the queued role. Listed, but under every hero who is.
const OFF_ROLE = -15;
export const MIN_ROLE_SHARE = 0.003;
const RISK_POINTS = -1;
const MAX_RISKS = 3;

interface Inputs {
  heroes: Hero[];
  matchups: MatchupTable;
  allies?: MatchupTable;
  meta: HeroMetaTable;
  profile: PlayerProfile | null;
  draft: DraftState;
  shape?: Record<number, HeroShape>;
  roleWins?: Record<number, { rate: number; games: number }>;
  rolePrior?: RolePrior;
  lanes?: LaneTable;
  buys?: ItemShares;
}

interface Context extends Inputs {
  enemies: Hero[];
  allyHeroes: Hero[];
  factors: ScoreFactors;
  counterModel: CounterModel;
  allyModel: CounterModel | null;
  roles: EnemyRoles;
  used: Set<number>;
  popularity: Map<number, number>;
  // Role -> chance of each hero for a position nobody has shown.
  hidden: Record<number, Array<{ heroId: number; chance: number }>>;
  roleTotals: Record<number, number>;
}

// reloadDynamicData swaps the tables wholesale rather than mutating them.
const modelCache = new WeakMap<object, CounterModel>();

function modelFor(table: MatchupTable, meta: HeroMetaTable, sign: 1 | -1): CounterModel {
  const cached = modelCache.get(table);
  if (cached) return cached;
  const model = fitCounterModel(table, meta, sign);
  modelCache.set(table, model);
  return model;
}

export function recommend(inputs: Inputs, limit = 0): Recommendation[] {
  const { heroes, matchups, allies, meta, profile, draft } = inputs;
  const heroById = new Map(heroes.map((hero) => [hero.id, hero]));
  const pick = (ids: number[]) =>
    ids.map((id) => heroById.get(id)).filter((hero): hero is Hero => Boolean(hero));
  const enemies = pick(draft.enemyPicks);
  const prior = inputs.rolePrior ?? {};

  const popularity = new Map<number, number>();
  for (const role of ROLES) {
    for (const [id, games] of Object.entries(prior[role] ?? {})) {
      popularity.set(Number(id), (popularity.get(Number(id)) ?? 0) + games);
    }
  }

  const allyHeroes = pick(draft.allyPicks);
  const used = new Set([...draft.allyPicks, ...draft.enemyPicks, ...draft.bans]);
  const lift = pickLift({ matchups, allies: allies ?? {}, meta }, enemies, allyHeroes);

  const context: Context = {
    ...inputs,
    enemies,
    allyHeroes,
    factors: { ...DEFAULT_FACTORS, ...draft.factors },
    counterModel: modelFor(matchups, meta, -1),
    allyModel: allies && Object.keys(allies).length > 0 ? modelFor(allies, meta, 1) : null,
    roles: enemyRoles(enemies, prior),
    used,
    popularity,
    hidden: Object.fromEntries(
      ROLES.map((role) => [role, hiddenChances(prior[role] ?? {}, used, lift)])
    ),
    roleTotals: Object.fromEntries(
      ROLES.map((role) => [role, Object.values(prior[role] ?? {}).reduce((sum, n) => sum + n, 0)])
    ),
  };

  const recs = heroes
    .filter(
      (hero) =>
        !context.used.has(hero.id) &&
        (!draft.poolOnly || (profile?.heroComfort?.[hero.id]?.comfortLevel ?? 0) >= POOL_STARS)
    )
    .map((hero) => recommendHero(hero, context));

  recs.sort((a, b) => b.totalScore - a.totalScore || a.heroId - b.heroId);
  return limit > 0 ? recs.slice(0, limit) : recs;
}

function recommendHero(hero: Hero, context: Context): Recommendation {
  const { yourRole } = context.draft;
  const roles = yourRole === 0 ? rolesForHero(hero) : [yourRole];
  const rows = roles.map((role) => scoreRole(hero, role, context));
  const best = rows.reduce((lead, row) => (row.totalScore > lead.totalScore ? row : lead));
  const matchups = context.enemies.map((enemy) => ({
    heroId: enemy.id,
    points: round1(counterEdge(hero.id, enemy.id, context)),
  }));
  return {
    heroId: hero.id,
    totalScore: best.totalScore,
    winRate: best.winRate,
    points: best.points,
    breakdown: best.breakdown,
    suggestedPosition: best.role,
    matchups,
    hiddenCarry: context.factors.counter ? round1(hiddenEdge(hero, 1, context)) : 0,
    risks: risksFor(hero, context),
    laneNet: best.laneNet,
    ...(yourRole === 0 ? { roleScores: rows } : {}),
  };
}

function rolesForHero(hero: Hero): number[] {
  const roles = new Set(hero.positions.filter((role) => ROLES.includes(role)));
  for (const role of ROLES) if (roleShape(hero.id, role)) roles.add(role);
  return roles.size > 0 ? [...roles].sort((a, b) => a - b) : [3];
}

function scoreRole(hero: Hero, role: number, context: Context): RoleScore {
  const { shape, roleWins, factors } = context;
  const inRole = shape ? (shape[hero.id] ?? null) : roleShape(hero.id, role);
  const measured = inRole ?? (shape ? null : (activeShape()[hero.id] ?? null));
  const record = roleWins ? (roleWins[hero.id] ?? null) : shape ? null : roleWinRate(hero.id, role);

  const base = record
    ? (record.rate * record.games + 0.5 * ROLE_PRIOR_GAMES) / (record.games + ROLE_PRIOR_GAMES)
    : 0.5;
  const lane = expectedLane(hero.id, role, context);
  const points: ScorePoints = {
    hero: factors.winRate ? (base - 0.5) * 100 : 0,
    counter: factors.counter ? counterPoints(hero, context) : 0,
    team: factors.synergy ? teamPoints(hero, role, context) : 0,
    lane: lane && factors.lane ? lane.points : 0,
    // Net worth at 10 minutes stands in for the lane until real results are fetched.
    shape: measured
      ? shapePoints(measured, { ...factors, lane: factors.lane && !context.lanes?.[role] })
      : 0,
    fit: factors.fit ? roleFit(hero, role, context.buys) : 0,
    offRole: playsRole(hero.id, role, inRole != null || shape != null, context) ? 0 : OFF_ROLE,
  };
  const total = 50 + Object.values(points).reduce((sum, value) => sum + value, 0);
  return {
    role,
    totalScore: round1(Math.max(0, Math.min(100, total))),
    winRate: record?.rate ?? null,
    laneNet: lane ? Math.round(lane.net) : null,
    points: Object.fromEntries(
      Object.entries(points).map(([key, value]) => [key, round1(value)])
    ) as unknown as ScorePoints,
    breakdown: {
      laneScore: measured?.lane ?? null,
      scaleScore: measured?.scale ?? null,
      impactScore: measured?.impact ?? null,
    },
  };
}

// Net lanes this hero should win in 100 against the enemies who will be there, shown
// or likely. Being good at lanes in general earns nothing, but being bad at them costs.
function expectedLane(
  heroId: number,
  role: number,
  context: Context
): { net: number; points: number } | null {
  const table = context.lanes?.[role];
  const own = table?.heroes[heroId];
  if (!table || !own) return null;
  const edge = (otherId: number) => (own.versus[otherId] ?? own.net) - own.net;
  let here = 0;
  for (const facing of LANE_OPPONENTS[role] ?? []) {
    for (const enemy of context.enemies) {
      here += context.roles.roleOf.get(enemy.id)![facing] * edge(enemy.id);
    }
    for (const row of context.hidden[facing]) {
      if (row.heroId !== heroId) here += context.roles.open[facing] * row.chance * edge(row.heroId);
    }
  }
  return {
    net: own.net - table.usual + here,
    points: LANE_POINTS * (here + Math.min(0, own.net - table.usual)),
  };
}

function playsRole(heroId: number, role: number, measured: boolean, context: Context): boolean {
  const total = context.roleTotals[role] ?? 0;
  if (!measured || total === 0) return measured;
  return (context.rolePrior?.[role]?.[heroId] ?? 0) / total >= MIN_ROLE_SHARE;
}

function shapePoints(shape: HeroShape, factors: ScoreFactors): number {
  let sum = 0;
  for (const key of ["lane", "scale", "impact"] as const) {
    if (!factors[key]) continue;
    sum += SHAPE_POINTS[key] * Math.min(0, (shape[key] - 50) / 50);
  }
  return sum;
}

// What the pairing adds beyond how strong the two heroes are, in points.
function pairEdge(
  table: MatchupTable,
  model: CounterModel,
  sign: 1 | -1,
  heroId: number,
  otherId: number,
  meta: HeroMetaTable
): number {
  const row = table[heroId]?.[otherId];
  const own = meta[heroId];
  const other = meta[otherId];
  if (!row || !own || !other || row.gamesPlayed < MATCHUP_SAMPLE_FLOOR) return 0;
  const expected = 0.5 + model.beta * (own.winRate - 0.5 + sign * (other.winRate - 0.5));
  return ((row.winRate - expected) * 100 * row.gamesPlayed) / (row.gamesPlayed + model.prior);
}

export function matchupEdge(
  matchups: MatchupTable,
  meta: HeroMetaTable,
  heroId: number,
  enemyId: number
): number {
  return pairEdge(matchups, modelFor(matchups, meta, -1), -1, heroId, enemyId, meta);
}

function counterEdge(heroId: number, enemyId: number, context: Context): number {
  return pairEdge(context.matchups, context.counterModel, -1, heroId, enemyId, context.meta);
}

function counterPoints(hero: Hero, context: Context): number {
  let sum = 0;
  for (const enemy of context.enemies) sum += counterEdge(hero.id, enemy.id, context);
  for (const role of ROLES) sum += hiddenEdge(hero, role, context);
  return sum;
}

// Each likely hero for a position nobody has shown, weighted by its chance.
function hiddenEdge(hero: Hero, role: number, context: Context): number {
  const open = context.roles.open[role];
  const rows = context.hidden[role].filter((row) => row.heroId !== hero.id);
  if (!(open > 0) || rows.length === 0) return 0;
  const average = (list: typeof rows) =>
    list.reduce((sum, row) => sum + row.chance * counterEdge(hero.id, row.heroId, context), 0) /
    list.reduce((sum, row) => sum + row.chance, 0);
  const expected = average(rows);
  if (!context.factors.winRate) return open * expected;
  // A role win rate already includes the usual opponents, so beside it only the
  // change this draft makes to them counts.
  const usual = hiddenChances(context.rolePrior?.[role] ?? {}, new Set([hero.id]));
  return open * (expected - average(usual));
}

// Common heroes still in the pool who would hurt this pick, worst first.
function risksFor(hero: Hero, context: Context): Array<{ heroId: number; points: number }> {
  if (context.enemies.length >= 5) return [];
  const total = [...context.popularity.values()].reduce((sum, games) => sum + games, 0);
  if (total === 0) return [];
  return [...context.popularity]
    .filter(([id, games]) => id !== hero.id && !context.used.has(id) && games / total >= 0.004)
    .map(([id, games]) => ({ heroId: id, points: counterEdge(hero.id, id, context), games }))
    .filter((row) => row.points <= RISK_POINTS)
    .sort((a, b) => a.points * a.games - b.points * b.games)
    .slice(0, MAX_RISKS)
    .map(({ heroId, points }) => ({ heroId, points: round1(points) }));
}

function teamPoints(hero: Hero, role: number, context: Context): number {
  const { allies, allyModel, allyHeroes, meta } = context;
  if (allyHeroes.length === 0) return 0;
  if (allies && allyModel) {
    return allyHeroes.reduce(
      (sum, ally) => sum + pairEdge(allies, allyModel, 1, hero.id, ally.id, meta),
      0
    );
  }
  return ((tagSynergy(hero, allyHeroes, role) - 50) / 50) * TAG_SYNERGY_POINTS;
}

// Used only until ally pair data has been fetched.
function tagSynergy(hero: Hero, allies: Hero[], yourRole: number): number {
  const allyRoles = new Set(allies.flatMap((ally) => ally.roles));
  let score = 50;
  for (const role of ["Initiator", "Disabler", "Durable", "Nuker", "Support"]) {
    if (!allyRoles.has(role) && hero.roles.includes(role)) score += 6;
  }
  if (yourRole === 1 && allyRoles.has("Carry") && hero.roles.includes("Carry")) score -= 18;
  if (!allyRoles.has("Durable") && hero.roles.includes("Durable")) score += 12;
  return Math.max(0, Math.min(100, score));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10 || 0;
}

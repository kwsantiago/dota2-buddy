import {
  MATCHUP_SAMPLE_FLOOR,
  activeShape,
  roleShape,
  roleWinRate,
  type HeroShape,
} from "../data/hero_shape.js";
import { fitCounterModel, type CounterModel } from "./calibration.js";
import type { LaneTable } from "./lanes.js";
import { fillsRole, roleFit, teamFor, type ItemShares, type ProRecords, type Team } from "./role_fit.js";
import {
  LANE_OPPONENTS,
  ROLES,
  enemyRoles,
  hiddenChances,
  pairLift,
  pickLift,
  teamCount,
  type EnemyRoles,
  type RolePrior,
} from "./opponents.js";
import {
  DEFAULT_FACTORS,
  type DraftState,
  type Hero,
  type HeroMetaTable,
  type MatchupTable,
  type Outlook,
  type PlayerProfile,
  type Recommendation,
  type RoleScore,
  type ScoreFactors,
  type ScorePoints,
} from "../types.js";

// Points for comparing picks in this draft. Matchups are in measured win chance. Lane,
// scaling, and impact are weighted on purpose, because that is how these picks are
// chosen. Win rate leans on Divine and Immortal, where heroes are played well.

const POOL_STARS = 3;
// Even games added to a role win rate. A rare pick is mostly played by its
// specialists, so a few hundred games say little about you on it.
const ROLE_PRIOR_GAMES = 1000;
// Points at the top of the scale, and the same taken off at the bottom.
const SHAPE_POINTS = { lane: 1.5, scale: 1.2, impact: 1.2 };
// Points per net lane won in 100. Matchups show about 0.024, part of which the counter
// score already holds. This is more on purpose, to favor strong laning.
const LANE_POINTS = 0.05;
const MAX_LANE_POINTS = 2;
// Points per point of win rate over 50%. More would predict wins a little better, but
// the cap keeps win rate from outranking a real counter.
const WIN_RATE_WEIGHT = { rank: 0.3, high: 0.5 };
const MAX_WIN_RATE_POINTS = 2;
const TAG_SYNERGY_POINTS = 1.5;
// Rarely or never played in the queued role. Listed, but under every hero who is.
const OFF_ROLE = -15;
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
  proRecords?: ProRecords;
  // Hero and role, like "2-3" -> results at Divine and Immortal.
  highWins?: Record<string, { wins?: number; games: number }>;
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
  team: Team;
  teams: number;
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
    teams: teamCount(meta),
    team: teamFor(allyHeroes, heroes, prior, inputs.buys),
    popularity,
    hidden: Object.fromEntries(
      ROLES.map((role) => [role, hiddenChances(prior[role] ?? {}, used, lift)])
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
    outlook: outlookFor(hero, best.role, context),
    risks: risksFor(hero, context),
    laneNet: best.laneNet,
    needs: best.needs,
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

  const high = context.highWins?.[`${hero.id}-${role}`];
  const lane = expectedLane(hero.id, role, context);
  const fit = roleFit(
    hero,
    role,
    context.buys ?? {},
    context.team,
    context.proRecords?.[`${hero.id}-${role}`]?.games
  );
  const points: ScorePoints = {
    hero: factors.winRate
      ? clamp(
          WIN_RATE_WEIGHT.rank * overEven(record?.rate, record?.games) +
            WIN_RATE_WEIGHT.high * overEven(high?.wins && high.wins / high.games, high?.games),
          MAX_WIN_RATE_POINTS
        )
      : 0,
    counter: factors.counter ? counterPoints(hero, context) : 0,
    team: factors.synergy ? teamPoints(hero, role, context) : 0,
    // Net worth at 10 minutes stands in for the lane until real results are fetched.
    lane: factors.lane ? (lane?.points ?? shapePoints(measured, "lane")) : 0,
    scale: factors.scale ? shapePoints(measured, "scale") : 0,
    impact: factors.impact ? shapePoints(measured, "impact") : 0,
    fit: fit.points,
    offRole: playsRole(hero, role, inRole != null || shape != null, context) ? 0 : OFF_ROLE,
  };
  const total = 50 + Object.values(points).reduce((sum, value) => sum + value, 0);
  return {
    role,
    totalScore: round1(Math.max(0, Math.min(100, total))),
    winRate: record?.rate ?? null,
    laneNet: lane ? Math.round(lane.net) : null,
    needs: fit.needs,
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

// Points of win rate over 50%, held toward even when there are few games.
function overEven(rate = 0.5, games = 0): number {
  return ((rate - 0.5) * 100 * games) / (games + ROLE_PRIOR_GAMES);
}

// Net lanes this hero should win in 100 against the enemies who will be there, shown
// or likely, and the points for it.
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
  const net = own.net - table.usual + here;
  return { net, points: clamp(net * LANE_POINTS, MAX_LANE_POINTS) };
}

function playsRole(hero: Hero, role: number, measured: boolean, context: Context): boolean {
  if (fillsRole(hero, role, context.rolePrior ?? {}, context.proRecords, context.buys)) return true;
  return measured && Object.keys(context.rolePrior?.[role] ?? {}).length === 0;
}

function shapePoints(shape: HeroShape | null, key: keyof HeroShape): number {
  return shape ? (SHAPE_POINTS[key] * (shape[key] - 50)) / 50 : 0;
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

// Who may still fill a position, given this pick: enemies pick into you, so a hero
// that beats yours shows up a little more often than its popularity says.
function hiddenRows(
  hero: Hero,
  role: number,
  context: Context
): Array<{ heroId: number; chance: number; points: number }> {
  const rows = context.hidden[role]
    .filter((row) => row.heroId !== hero.id)
    .map((row) => ({
      heroId: row.heroId,
      chance:
        row.chance * pairLift(context.matchups, context.meta, context.teams, hero.id, row.heroId),
      points: counterEdge(hero.id, row.heroId, context),
    }));
  const total = rows.reduce((sum, row) => sum + row.chance, 0);
  return total > 0 ? rows.map((row) => ({ ...row, chance: row.chance / total })) : [];
}

function hiddenEdge(hero: Hero, role: number, context: Context): number {
  const open = context.roles.open[role];
  if (!(open > 0)) return 0;
  return (
    open * hiddenRows(hero, role, context).reduce((sum, row) => sum + row.chance * row.points, 0)
  );
}

// The core you meet first: their carry from the offlane side, their offlaner from the
// safelane side, their mid from mid.
const KEY_OPPONENT: Record<number, number> = { 1: 3, 2: 2, 3: 1, 4: 1, 5: 3 };
const CLEAR_EDGE = 1;
const MAX_NAMED = 3;

function outlookFor(hero: Hero, role: number, context: Context): Outlook | null {
  const facing = KEY_OPPONENT[role];
  if (!facing || context.roles.open[facing] < 0.5) return null;
  const rows = hiddenRows(hero, facing, context);
  if (rows.length === 0) return null;
  const sum = (list: typeof rows) => list.reduce((total, row) => total + row.chance, 0);
  const bad = rows.filter((row) => row.points <= -CLEAR_EDGE);
  return {
    role: facing,
    good: sum(rows.filter((row) => row.points >= CLEAR_EDGE)),
    bad: sum(bad),
    worst: bad
      .sort((a, b) => a.chance * a.points - b.chance * b.points)
      .slice(0, MAX_NAMED)
      .map((row) => ({ heroId: row.heroId, points: round1(row.points) })),
  };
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

function clamp(n: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10 || 0;
}

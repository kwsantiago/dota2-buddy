import type { Hero, HeroMetaTable, MatchupTable } from "../types.js";

// Games each hero played in each position: role -> hero -> games.
export type RolePrior = Record<number, Record<number, number>>;

export const ROLES = [1, 2, 3, 4, 5];
export const CARRY = 1;
export const OFFLANE = 3;
// Only 1 in 10 pro offlaners starts these on the current patch, so nothing suggests
// them there. The gold goes to lane stats instead.
export const OFFLANE_SKIPS: ReadonlySet<string> = new Set(["quelling_blade"]);

// Who you stand against for the first ten minutes.
export const LANE_OPPONENTS: Record<number, number[]> = {
  1: [3, 4],
  2: [2],
  3: [1, 5],
  4: [1, 5],
  5: [3, 4],
};

const COMMON_SHARE = 0.003;
export const FLEX_SHARE = 0.002;
const FLEX_OWN_SHARE = 0.05;

// A hero belongs in a role when it is common there. The offlane also takes a less
// common hero when it is a real part of how that hero is played, like Phoenix. Only
// there does the tank and initiator rule catch the odd ones, like Omniknight mid.
export function playedIn(prior: RolePrior, heroId: number, role: number): boolean {
  const games = prior[role]?.[heroId] ?? 0;
  const total = Object.values(prior[role] ?? {}).reduce((sum, n) => sum + n, 0);
  if (games === 0 || total === 0) return false;
  const share = games / total;
  if (share >= COMMON_SHARE || role !== OFFLANE) return share >= COMMON_SHARE;
  const own = ROLES.reduce((sum, at) => sum + (prior[at]?.[heroId] ?? 0), 0);
  return share >= FLEX_SHARE && games / own >= FLEX_OWN_SHARE;
}

export interface EnemyRoles {
  // Enemy hero -> role -> chance of that role.
  roleOf: Map<number, Record<number, number>>;
  // Role -> chance that nobody shown plays it.
  open: Record<number, number>;
}

function roleShare(hero: Hero, prior: RolePrior): Record<number, number> {
  const games = ROLES.map((role) => prior[role]?.[hero.id] ?? 0);
  const total = games.reduce((sum, n) => sum + n, 0);
  return Object.fromEntries(
    ROLES.map((role, i) => [
      role,
      // The floor keeps every lineup possible, even five heroes who all play mid.
      0.005 +
        (total > 0
          ? games[i] / total
          : hero.positions.includes(role)
            ? 1 / hero.positions.length
            : 0),
    ])
  );
}

// Teams show supports first, so a hero who can play both is a support more often when
// it comes early. How much more, by pick, from 591 Archon teams with pick order. It
// held up on games left out of the fit. Nothing is left to guess once all five are in.
const EARLY_SUPPORT = [2, 2, 1.3, 1.3];

function shareAt(hero: Hero, index: number, shown: number, prior: RolePrior): Record<number, number> {
  const share = roleShare(hero, prior);
  const lift = shown < 5 ? (EARLY_SUPPORT[index] ?? 1) : 1;
  return { ...share, 4: share[4] * lift, 5: share[5] * lift };
}

// Two enemies cannot share a position, so the picks are placed together. They are
// expected in the order they were shown.
export function enemyRoles(enemies: Hero[], prior: RolePrior): EnemyRoles {
  const shares = enemies.map((enemy, i) => shareAt(enemy, i, enemies.length, prior));
  const roleOf = new Map(
    enemies.map((enemy) => [enemy.id, Object.fromEntries(ROLES.map((role) => [role, 0]))])
  );
  const open: Record<number, number> = Object.fromEntries(ROLES.map((role) => [role, 0]));
  let total = 0;

  const place = (index: number, taken: number[], weight: number) => {
    if (index === enemies.length) {
      total += weight;
      taken.forEach((role, i) => {
        roleOf.get(enemies[i].id)![role] += weight;
      });
      for (const role of ROLES) if (!taken.includes(role)) open[role] += weight;
      return;
    }
    for (const role of ROLES) {
      if (!taken.includes(role)) place(index + 1, [...taken, role], weight * shares[index][role]);
    }
  };
  place(0, [], 1);

  for (const role of ROLES) {
    open[role] /= total;
    for (const row of roleOf.values()) row[role] /= total;
  }
  return { roleOf, open };
}

export interface PickTables {
  matchups: MatchupTable;
  allies: MatchupTable;
  meta: HeroMetaTable;
}

// Even games added to a pair, so a rare pairing does not swing the odds.
const PAIR_PRIOR_GAMES = 200;

export function teamCount(meta: HeroMetaTable): number {
  return Object.values(meta).reduce((sum, row) => sum + row.pickRate, 0) / 5;
}

// How much more often two heroes meet than their popularity alone would give.
export function pairLift(
  table: MatchupTable,
  meta: HeroMetaTable,
  teams: number,
  shown: number,
  hidden: number
): number {
  const usual =
    teams > 0 ? ((meta[shown]?.pickRate ?? 0) * (meta[hidden]?.pickRate ?? 0)) / teams : 0;
  if (usual === 0) return 1;
  // No row can also mean the table was never fetched, which says nothing.
  const seen = table[shown]?.[hidden]?.gamesPlayed ?? usual;
  return (seen + PAIR_PRIOR_GAMES) / (usual + PAIR_PRIOR_GAMES);
}

// How much likelier a hidden hero is given the picks shown: people pick with their
// team and against ours. On held-out drafts this beats popularity alone.
export function pickLift(
  tables: PickTables,
  enemies: Hero[],
  ours: Hero[]
): (heroId: number) => number {
  const { matchups, allies, meta } = tables;
  const teams = teamCount(meta);
  return (heroId) =>
    enemies.reduce((sum, hero) => sum * pairLift(allies, meta, teams, hero.id, heroId), 1) *
    ours.reduce((sum, hero) => sum * pairLift(matchups, meta, teams, hero.id, heroId), 1);
}

// Chance of each hero still in the pool, for a position nobody has shown.
export function hiddenChances(
  games: Record<number, number>,
  used: Set<number>,
  lift: (heroId: number) => number = () => 1
): Array<{ heroId: number; chance: number }> {
  const rows = Object.entries(games)
    .map(([id, n]) => ({ heroId: Number(id), chance: n }))
    .filter((row) => !used.has(row.heroId))
    .map((row) => ({ ...row, chance: row.chance * lift(row.heroId) }));
  const total = rows.reduce((sum, row) => sum + row.chance, 0);
  return total > 0 ? rows.map((row) => ({ ...row, chance: row.chance / total })) : [];
}

export interface LikelyEnemy {
  heroId: number;
  role: number;
  chance: number;
  shown: boolean;
}

// For each position asked for: shown enemies who probably play it, then the usual
// heroes when nobody shown does.
export function likelyEnemies(
  roles: number[],
  enemies: Hero[],
  used: Set<number>,
  prior: RolePrior,
  lift?: (heroId: number) => number,
  limit = 6
): LikelyEnemy[] {
  const { roleOf, open } = enemyRoles(enemies, prior);
  const out: LikelyEnemy[] = [];
  for (const role of roles) {
    const rows: LikelyEnemy[] = enemies.map((enemy) => ({
      heroId: enemy.id,
      role,
      chance: roleOf.get(enemy.id)![role],
      shown: true,
    }));
    for (const row of hiddenChances(prior[role] ?? {}, used, lift)) {
      rows.push({ heroId: row.heroId, role, chance: open[role] * row.chance, shown: false });
    }
    out.push(
      ...rows
        .filter((row) => row.chance >= (row.shown ? 0.1 : 0.02))
        .sort((a, b) => b.chance - a.chance)
        .slice(0, limit)
    );
  }
  return out;
}

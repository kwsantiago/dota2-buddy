import { coreItems, type HeroBuild, type ItemInfo } from "./coach.js";

// Builds from ranked games at your rank, which cover every hero and role people play.

export interface RankedCounts {
  games: number;
  wins: number;
  items: Array<{ itemId: number; copy: number; minute: number; games: number }>;
  // Kept apart by the source. The first pair only.
  boots: Array<{ itemId: number; minute: number; games: number }>;
  // How many games took the first point, or the last one, at each level.
  first: Array<{ abilityId: number; level: number; games: number }>;
  maxed: Array<{ abilityId: number; level: number; games: number }>;
}

const MIN_GAMES = 200;
// Item choices are more spread out here than in league games.
// The lower bars are only for a role where nothing is a common buy.
const CORE_SHARES = [0.15, 0.08, 0.03, 0];
const MIN_CORE = 3;
const EARLY_MINUTE = 10;
const EARLY_SHARE = 0.25;
const MAX_EARLY = 4;
const LEVELS = 10;
const RANKS = 4;
// Quas, Wex, and Exort take seven points.
const LONG_SKILLS = new Set([5370, 5371, 5372]);
const LONG_RANKS = 7;
const ULTIMATE_LEVEL = 6;
// Other heroes' abilities show up in a few games through Rubick, Morphling, and the like.
const REAL_SHARE = 0.25;

function typical(rows: Array<{ at: number; games: number }>): number {
  const total = rows.reduce((sum, row) => sum + row.games, 0);
  let seen = 0;
  for (const row of [...rows].sort((a, b) => a.at - b.at)) {
    seen += row.games;
    if (seen >= total / 2) return row.at;
  }
  return Infinity;
}

function byKey<T>(rows: T[], keyOf: (row: T) => number): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const row of rows) {
    const list = out.get(keyOf(row));
    if (list) list.push(row);
    else out.set(keyOf(row), [row]);
  }
  return out;
}

// The counts say when each skill is first taken and when it is maxed, not the full
// order. First points go where they usually go, and the rest follow the usual max order.
export function skillOrder(counts: RankedCounts, isSkill: (id: number) => boolean): number[] {
  const maxed = byKey(counts.maxed, (row) => row.abilityId);
  const skills = [...byKey(counts.first, (row) => row.abilityId)]
    .filter(
      ([id, rows]) =>
        isSkill(id) && rows.reduce((sum, row) => sum + row.games, 0) >= counts.games * REAL_SHARE
    )
    .map(([id, rows]) => ({
      id,
      first: typical(rows.map((row) => ({ at: row.level, games: row.games }))),
      max: typical((maxed.get(id) ?? []).map((row) => ({ at: row.level, games: row.games }))),
      rank: 0,
      last: 0,
    }));
  const out: number[] = [];
  for (let level = 1; level <= LEVELS; level++) {
    const due = skills
      .filter((skill) => skill.rank === 0 && skill.first <= level)
      .sort((a, b) => b.first - a.first)[0];
    const next =
      due ??
      skills
        .filter(
          (skill) =>
            skill.rank > 0 &&
            skill.first < ULTIMATE_LEVEL &&
            skill.rank <
              Math.min(LONG_SKILLS.has(skill.id) ? LONG_RANKS : RANKS, Math.ceil(level / 2))
        )
        .sort((a, b) => a.max - b.max)[0] ??
      skills.filter((skill) => skill.rank === 0).sort((a, b) => a.first - b.first)[0];
    if (!next) break;
    next.rank += 1;
    out.push(next.id);
  }
  return out;
}

function earlyItems(
  counts: RankedCounts,
  itemById: Map<number, { key: string; info: ItemInfo }>
): NonNullable<HeroBuild["early"]> {
  const early = counts.items.filter((row) => row.minute <= EARLY_MINUTE);
  const share = (rows: typeof early) => rows.reduce((sum, row) => sum + row.games, 0) / counts.games;
  return [...byKey(early, (row) => row.itemId)]
    .flatMap(([id, rows]) => {
      const item = itemById.get(id);
      // Built from parts but too small for the core list, like Bracer or Magic Wand.
      if (!item || item.info.finished || item.info.parts.length === 0) return [];
      const first = rows.filter((row) => row.copy === 0);
      const second = rows.filter((row) => row.copy === 1);
      return [
        {
          key: item.key,
          share: share(first),
          minute: typical(first.map((row) => ({ at: row.minute, games: row.games }))),
          copies: share(second) >= EARLY_SHARE ? 2 : 1,
        },
      ];
    })
    .filter((row) => row.share >= EARLY_SHARE)
    .sort((a, b) => b.share - a.share)
    .slice(0, MAX_EARLY)
    .sort((a, b) => a.minute - b.minute)
    .map(({ key, minute, copies }) => ({ key, minute, copies }));
}

export function rankedBuild(
  counts: RankedCounts,
  start: string[],
  itemById: Map<number, { key: string; info: ItemInfo }>,
  items: Record<string, ItemInfo>,
  isSkill: (id: number) => boolean,
  source: "ranked" | "high" = "ranked"
): HeroBuild | null {
  if (counts.games < MIN_GAMES) return null;
  const boot = [...counts.boots]
    .filter((row) => itemById.get(row.itemId)?.info.finished)
    .sort((a, b) => b.games - a.games)
    .slice(0, 1);
  const rows = [
    ...byKey([...boot, ...counts.items.filter((row) => row.copy === 0)], (row) => row.itemId),
  ].flatMap(([id, list]) => {
    const item = itemById.get(id);
    if (!item?.info.finished) return [];
    return [
      {
        key: item.key,
        share: list.reduce((sum, row) => sum + row.games, 0) / counts.games,
        minute: typical(list.map((row) => ({ at: row.minute, games: row.games }))),
      },
    ];
  });
  const cores = CORE_SHARES.map((share) => coreItems(rows, items, share));
  return {
    games: Math.round(counts.games),
    wins: counts.wins,
    source,
    start,
    early: earlyItems(counts, itemById),
    core: cores.find((core) => core.length >= MIN_CORE) ?? cores[cores.length - 1],
    skills: skillOrder(counts, isSkill),
  };
}

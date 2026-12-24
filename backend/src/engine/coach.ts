import { OFFLANE } from "./opponents.js";

// Starting items, item timings, and skill order from league games.

// `role` is the position, 1 to 5.
export interface LeagueGame {
  // Played on the current patch.
  current: boolean;
  won: boolean;
  hero: number;
  role: number;
  buys: Array<[key: string, time: number]> | null;
  skills: number[] | null;
  // Enemy hero and the lane it played: 1 safe, 2 mid, 3 off.
  enemies: Array<[hero: number, lane: number | null]> | null;
}

export interface ItemInfo {
  id: number;
  label: string;
  cost: number;
  // Big enough to be a decision of its own, not a component.
  finished: boolean;
  parts: string[];
}

export interface Tally {
  games: number;
  wins: number;
}

export interface HeroBuild {
  games: number;
  wins?: number;
  source: "patch" | "older" | "yours" | "ranked" | "high";
  start: string[];
  // Bought with the gold from the first runes, when it is not part of the start.
  afterRunes?: string[];
  // Small items for the lane, from ranked games. `copies` is 2 when two are common.
  early?: Array<{ key: string; minute: number; copies: number }>;
  core: Array<{ key: string; share: number; minute: number }>;
  skills: number[];
}

export interface CoachData {
  generatedAt?: string;
  games: number;
  builds: Record<string, HeroBuild>;
  // Hero-role key -> league games and wins on this patch.
  records: Record<string, Tally>;
  // Hero id -> item -> share of its games. Keeps odd items off a hero.
  buys: Record<number, Record<string, number>>;
  // The same from core games only, for heroes with enough of them.
  coreBuys: Record<number, Record<string, number>>;
}

const START_GOLD = 600;
// Handed out for free, so they are not a choice.
export const FREE = /^ward_/;
const START_SHARE = 0.35;
// Spends what is left on the next most common items.
const FILL_SHARE = 0.15;
const START_TANGO_SHARE = 0.5;
const RUNE_SECONDS = 60;
// An offlaner skips it unless most pros on the hero start it.
const OFFLANE_QUELLING_SHARE = 0.5;
// Only ever on the way to something else, so never a goal.
export const PARTS_ONLY = new Set(["sange", "yasha", "kaya", "lesser_crit", "soul_booster"]);
const MIN_BUILD_GAMES = 8;
const MIN_CORE_GAMES = 10;
const CORE_SHARE = 0.3;
const MAX_CORE = 7;
// A part is left off once its upgrade is bought in most of the same games.
const UPGRADED_SHARE = 0.6;
const SKILL_LEVELS = 10;

const pushTo = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};
const bump = (map: Map<string, number>, key: string, by = 1) =>
  map.set(key, (map.get(key) ?? 0) + by);

function startingItems(game: LeagueGame): string[] {
  return (game.buys ?? [])
    .filter(([key, time]) => time <= 0 && !FREE.test(key))
    .map(([key]) => key);
}

function finishedBuys(game: LeagueGame, items: Record<string, ItemInfo>): Map<string, number> {
  const first = new Map<string, number>();
  for (const [key, time] of game.buys ?? []) {
    if (items[key]?.finished && !first.has(key)) first.set(key, time);
  }
  return first;
}

// Many pros open with stats and buy the Tango with rune gold in the first minute.
function afterRunes(games: LeagueGame[], start: string[]): string[] {
  if (start.includes("tango")) return [];
  const byFirstMinute = games.filter((game) =>
    (game.buys ?? []).some(([key, time]) => key === "tango" && time <= RUNE_SECONDS)
  );
  return byFirstMinute.length / games.length >= START_TANGO_SHARE ? ["tango"] : [];
}

function commonStart(games: LeagueGame[], items: Record<string, ItemInfo>): string[] {
  // The second Iron Branch is its own entry, so copies are kept only when usual.
  const counts = new Map<string, number>();
  for (const game of games) {
    const seen = new Map<string, number>();
    for (const key of startingItems(game)) {
      bump(seen, key);
      bump(counts, `${key}#${seen.get(key)}`);
    }
  }
  const out: string[] = [];
  let gold = START_GOLD;
  const offlane = games[0]?.role === OFFLANE;
  const ranked = [...counts]
    .map(([entry, count]) => ({ entry, key: entry.split("#")[0], share: count / games.length }))
    // Starting with stats and buying it at the runes is its own choice, shown apart.
    .filter((row) => !(row.key === "tango" && row.share < START_TANGO_SHARE))
    .filter(
      (row) => !(offlane && row.key === "quelling_blade" && row.share < OFFLANE_QUELLING_SHARE)
    )
    .sort((a, b) => b.share - a.share);
  for (const least of [START_SHARE, FILL_SHARE]) {
    for (const row of ranked) {
      const cost = items[row.key]?.cost;
      const pass = least === START_SHARE ? row.share >= least : row.share >= least && row.share < START_SHARE;
      if (!pass || cost == null || cost > gold) continue;
      out.push(row.key);
      gold -= cost;
    }
  }
  return out.sort();
}

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

// Follows the games that took the same points so far, so the order is one a
// player really used and never puts a fifth point in a skill.
function commonSkills(games: LeagueGame[], isSkill: (id: number) => boolean): number[] {
  const orders = games
    .map((game) => (game.skills ?? []).filter(isSkill))
    .filter((order) => order.length >= SKILL_LEVELS);
  const out: number[] = [];
  const state = (order: number[]) => [...order].sort((a, b) => a - b).join();
  while (out.length < SKILL_LEVELS) {
    const now = state(out);
    const votes = new Map<number, number>();
    for (const order of orders) {
      if (state(order.slice(0, out.length)) !== now) continue;
      votes.set(order[out.length], (votes.get(order[out.length]) ?? 0) + 1);
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] < 3) break;
    out.push(best[0]);
  }
  return out;
}

function shares(games: LeagueGame[], keysOf: (game: LeagueGame) => Iterable<string>) {
  const counts = new Map<string, number>();
  for (const game of games) for (const key of new Set(keysOf(game))) bump(counts, key);
  return Object.fromEntries([...counts].map(([key, n]) => [key, n / games.length]));
}

export function coreItems(
  rows: HeroBuild["core"],
  items: Record<string, ItemInfo>,
  minShare: number
): HeroBuild["core"] {
  return rows
    .filter((row) => row.share >= minShare && !PARTS_ONLY.has(row.key))
    .filter(
      (row, _, kept) =>
        !kept.some(
          (other) =>
            items[other.key]?.parts.includes(row.key) && other.share >= row.share * UPGRADED_SHARE
        )
    )
    .sort((a, b) => b.share - a.share)
    .slice(0, MAX_CORE)
    .map((row) => ({ ...row, share: Math.round(row.share * 100) / 100 }))
    .sort((a, b) => a.minute - b.minute);
}

export function buildCoach(
  games: LeagueGame[],
  items: Record<string, ItemInfo>,
  isSkill: (abilityId: number) => boolean
): CoachData {
  const byBuild = new Map<string, LeagueGame[]>();
  const byHero = new Map<number, LeagueGame[]>();
  for (const game of games) {
    pushTo(byBuild, `${game.hero}-${game.role}`, game);
    pushTo(byHero, game.hero, game);
  }

  const builds: Record<string, HeroBuild> = {};
  for (const [key, all] of byBuild) {
    const current = all.filter((game) => game.current);
    const onPatch = current.length >= MIN_BUILD_GAMES;
    const rows = onPatch ? current : all;
    if (rows.length < MIN_BUILD_GAMES) continue;
    const times = new Map<string, number[]>();
    for (const game of rows) {
      for (const [item, time] of finishedBuys(game, items)) pushTo(times, item, time);
    }
    const start = commonStart(rows, items);
    builds[key] = {
      games: rows.length,
      source: onPatch ? "patch" : "older",
      start,
      afterRunes: afterRunes(rows, start),
      core: coreItems(
        [...times].map(([item, at]) => ({
          key: item,
          share: at.length / rows.length,
          minute: Math.round(median(at) / 60),
        })),
        items,
        CORE_SHARE
      ),
      skills: commonSkills(rows, isSkill),
    };
  }

  const records: Record<string, Tally> = {};
  for (const [key, all] of byBuild) {
    const current = all.filter((game) => game.current);
    if (current.length === 0) continue;
    records[key] = { games: current.length, wins: current.filter((game) => game.won).length };
  }

  const finished = (game: LeagueGame) => finishedBuys(game, items).keys();
  const buys: Record<number, Record<string, number>> = {};
  const coreBuys: Record<number, Record<string, number>> = {};
  for (const [hero, rows] of byHero) {
    buys[hero] = shares(rows, finished);
    const core = rows.filter((game) => game.role <= 3);
    if (core.length >= MIN_CORE_GAMES) coreBuys[hero] = shares(core, finished);
  }

  return {
    games: games.length,
    builds,
    records,
    buys,
    coreBuys,
  };
}

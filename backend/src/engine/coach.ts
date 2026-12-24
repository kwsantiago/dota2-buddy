import { OFFLANE } from "./opponents.js";

// Starting items, item timings, and skill order from league games on this patch,
// and the items people buy more often when a given enemy is in the game.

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

// `more` is how many times as often the item is bought when that enemy is there.
export interface Lift {
  key: string;
  more: number;
  games: number;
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
  versus: Record<number, Lift[]>;
  lane: Record<string, Lift[]>;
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
const PARTS_ONLY = new Set(["sange", "yasha", "kaya", "lesser_crit", "soul_booster"]);
const MIN_BUILD_GAMES = 8;
const MIN_CORE_GAMES = 10;
const CORE_SHARE = 0.3;
const MAX_CORE = 7;
// A part is left off once its upgrade is bought in most of the same games.
const UPGRADED_SHARE = 0.6;
const SKILL_LEVELS = 10;
const MIN_ENEMY_GAMES = 30;
const MIN_MORE = 1.25;
const MIN_BOUGHT = 8;
// Standard errors above the usual rate before a difference is more than luck.
const MIN_Z = 2.5;
const LANE_SWAPS = ["magic_stick", "ring_of_protection", "orb_of_venom", "blight_stone", "boots"];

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

// Each game is compared with what those same heroes usually buy, so an item does
// not look like an answer to an enemy just because its usual buyer was there.
function lifts(
  games: LeagueGame[],
  enemiesOf: (game: LeagueGame) => number[],
  boughtIn: (game: LeagueGame) => Iterable<string>,
  usual: (game: LeagueGame) => Record<string, number>
): Record<number, Lift[]> {
  const count = new Map<number, number>();
  const actual = new Map<number, Map<string, number>>();
  const expected = new Map<number, Map<string, number>>();
  for (const game of games) {
    const bought = new Set(boughtIn(game));
    const rates = usual(game);
    for (const enemy of new Set(enemiesOf(game))) {
      count.set(enemy, (count.get(enemy) ?? 0) + 1);
      if (!actual.has(enemy)) actual.set(enemy, new Map());
      if (!expected.has(enemy)) expected.set(enemy, new Map());
      for (const key of bought) bump(actual.get(enemy)!, key);
      for (const [key, rate] of Object.entries(rates)) bump(expected.get(enemy)!, key, rate);
    }
  }
  const out: Record<number, Lift[]> = {};
  for (const [enemy, total] of count) {
    if (total < MIN_ENEMY_GAMES) continue;
    const rows = [...expected.get(enemy)!].flatMap(([key, usualCount]) => {
      const seen = actual.get(enemy)!.get(key) ?? 0;
      const more = seen / usualCount;
      const spread = Math.sqrt(usualCount * Math.max(0.05, 1 - usualCount / total));
      if (seen < MIN_BOUGHT || more < MIN_MORE || (seen - usualCount) / spread < MIN_Z) return [];
      return [{ key, more: Math.round(more * 10) / 10, games: seen }];
    });
    if (rows.length > 0) out[enemy] = rows.sort((a, b) => b.more - a.more);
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
  const byRole = new Map<number, LeagueGame[]>();
  for (const game of games) {
    pushTo(byBuild, `${game.hero}-${game.role}`, game);
    pushTo(byHero, game.hero, game);
    pushTo(byRole, game.role, game);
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

  const lane: Record<string, Lift[]> = {};
  const swaps = (game: LeagueGame) =>
    startingItems(game).filter((key) => LANE_SWAPS.includes(key));
  const startShares = new Map([...byHero].map(([hero, rows]) => [hero, shares(rows, swaps)]));
  for (const [role, rows] of byRole) {
    const facing = role === 2 ? 2 : role === 1 || role === 5 ? 3 : 1;
    const found = lifts(
      rows,
      (game) => (game.enemies ?? []).filter(([, at]) => at === facing).map(([hero]) => hero),
      swaps,
      (game) => startShares.get(game.hero) ?? {}
    );
    for (const [enemy, list] of Object.entries(found)) lane[`${enemy}-${role}`] = list;
  }

  return {
    games: games.length,
    builds,
    records,
    buys,
    coreBuys,
    versus: lifts(
      games,
      (game) => (game.enemies ?? []).map(([hero]) => hero),
      finished,
      (game) => buys[game.hero] ?? {}
    ),
    lane,
  };
}

const HERO_BUYS_IT = 0.05;
const MAX_ANSWERS = 4;
// Ranks a guide's answer beside an item bought twice as often.
const GUIDE_WEIGHT = 2;

export interface Answer {
  key: string;
  // No `more` when the item comes from a written guide.
  against: Array<{ heroId: number; more?: number }>;
}

// Items this hero does buy that show up more against these enemies.
export function answersFor(
  coach: CoachData | null,
  heroId: number,
  enemies: number[],
  own: Record<string, number[]> = {}
): Answer[] {
  const found = new Map<string, Answer["against"]>();
  for (const [key, against] of Object.entries(own)) {
    for (const enemy of enemies) if (against.includes(enemy)) pushTo(found, key, { heroId: enemy });
  }
  for (const enemy of enemies) {
    for (const lift of coach?.versus[enemy] ?? []) {
      if (found.get(lift.key)?.some((row) => row.heroId === enemy)) continue;
      if ((coach?.buys[heroId]?.[lift.key] ?? 0) < HERO_BUYS_IT) continue;
      pushTo(found, lift.key, { heroId: enemy, more: lift.more });
    }
  }
  const weight = (rows: Answer["against"]) =>
    rows.reduce((sum, row) => sum + Math.log(row.more ?? GUIDE_WEIGHT), 0);
  return [...found]
    .sort((a, b) => weight(b[1]) - weight(a[1]))
    .slice(0, MAX_ANSWERS)
    .map(([key, against]) => ({ key, against: against.sort((a, b) => (b.more ?? GUIDE_WEIGHT) - (a.more ?? GUIDE_WEIGHT)) }));
}

export function laneSwaps(coach: CoachData, role: number, laners: number[]): Answer[] {
  const found = new Map<string, Answer["against"]>();
  for (const heroId of laners) {
    for (const lift of coach.lane[`${heroId}-${role}`] ?? []) {
      pushTo(found, lift.key, { heroId, more: lift.more });
    }
  }
  return [...found].map(([key, against]) => ({ key, against }));
}

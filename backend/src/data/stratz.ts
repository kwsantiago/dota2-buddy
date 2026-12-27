import { FREE, type ItemInfo } from "../engine/coach.js";
import type { LaneRow } from "../engine/lanes.js";
import { OFFLANE, OFFLANE_SKIPS } from "../engine/opponents.js";
import type { RankedCounts } from "../engine/ranked_build.js";

const STRATZ = "https://api.stratz.com/graphql";
const BRACKET = "CRUSADER_ARCHON";
// Who gets picked differs between the two, and here Stratz can tell them apart.
const PICK_BRACKET = "ARCHON";
// Better players to copy builds from, where they play the hero enough.
const HIGH_BRACKET = "DIVINE_IMMORTAL";
const ROLES = [1, 2, 3, 4, 5];
const ATTEMPTS = 4;
const RETRY_MS = 5_000;
// The limit is counted per minute.
const RATE_LIMIT_MS = 61_000;
// Stays under 150 requests a minute.
const GAP_MS = 500;
const HEROES_PER_REQUEST = 2;

const WEEK_SECONDS = 7 * 86_400;

// Stratz answers with the week so far unless told otherwise, which on a Thursday is a
// few hours. The last full week is used, unless it is from before the patch.
export function statsWeek(now: number, patch: number): number | null {
  const week = (Math.floor(now / WEEK_SECONDS) - 1) * WEEK_SECONDS;
  return week >= patch ? week : null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A malformed key would otherwise be quoted back in the fetch error.
function stratzKey(): string {
  const key = process.env.STRATZ_API_KEY?.trim();
  if (!key) throw new Error("Set STRATZ_API_KEY in backend/.env first.");
  if (!/^[\w.-]+$/.test(key)) throw new Error("STRATZ_API_KEY in backend/.env is malformed.");
  return key;
}

export async function stratzStats(fields: string): Promise<Record<string, unknown>> {
  const key = stratzKey();
  let last = "";
  let wait = 0;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (wait > 0) await sleep(wait);
    wait = RETRY_MS * (attempt + 1);
    try {
      const res = await fetch(STRATZ, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "User-Agent": "STRATZ_API",
        },
        body: JSON.stringify({ query: `{ heroStats { ${fields} } }` }),
        signal: AbortSignal.timeout(40_000),
      });
      if (res.status === 401 || res.status === 403) {
        last = `${res.status}, check STRATZ_API_KEY`;
        break;
      }
      if (!res.ok) {
        last = String(res.status);
        if (res.status === 429) {
          console.log("Stratz asked us to slow down, waiting a minute…");
          wait = RATE_LIMIT_MS;
        }
        continue;
      }
      const body = (await res.json()) as {
        data?: { heroStats?: Record<string, unknown> };
        errors?: Array<{ message: string }>;
      };
      if (body.data?.heroStats && !body.errors?.length) return body.data.heroStats;
      last = body.errors?.[0]?.message ?? "no data";
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`Stratz query failed: ${last}`);
}

interface OutcomeRow {
  heroId2: number;
  matchCount: number;
  winCount: number;
  lossCount: number;
  stompWinCount: number;
  stompLossCount: number;
}

interface StartRow {
  itemId: number;
  instance: number;
  matchCount: number;
}

interface ItemRow {
  itemId: number;
  instance: number;
  time: number;
  matchCount: number;
}

interface BootRow {
  itemId: number;
  instance: number;
  timeAverage: number;
  matchCount: number;
}

function skillRows(value: unknown): RankedCounts["first"] {
  return ((value ?? []) as Array<{ abilityId: number; level: number; matchCount: number }>).map(
    (row) => ({ abilityId: row.abilityId, level: row.level, games: row.matchCount })
  );
}

// Hero-role key -> starting items, most bought first, one row per copy.
export type StartCounts = Record<string, Array<{ itemId: number; copy: number; games: number }>>;

export interface BuildCounts {
  starts: StartCounts;
  builds: Record<string, RankedCounts>;
}

function buildFields(prefix: string, args: string): string {
  return `
    ${prefix}s: itemStartingPurchase(${args}) { itemId instance matchCount }
    ${prefix}i: itemFullPurchase(${args}, matchLimit: 0) { itemId instance time matchCount }
    ${prefix}b: itemBootPurchase(${args}) { itemId instance timeAverage matchCount }
    ${prefix}f: abilityMinLevel(${args}) { abilityId level matchCount winCount }
    ${prefix}m: abilityMaxLevel(${args}) { abilityId level matchCount }`;
}

function readBuild(
  stats: Record<string, unknown>,
  prefix: string
): { counts: RankedCounts; start: StartCounts[string] } {
  const rows = <T>(name: string) => (stats[`${prefix}${name}`] ?? []) as T[];
  const first = skillRows(stats[`${prefix}f`]);
  // The same copy comes back twice when an ally sometimes hands it over.
  const copies = new Map<string, StartCounts[string][number]>();
  for (const row of rows<StartRow>("s")) {
    const key = `${row.itemId}-${row.instance}`;
    const seen = copies.get(key);
    if (seen) seen.games += row.matchCount;
    else copies.set(key, { itemId: row.itemId, copy: row.instance, games: row.matchCount });
  }
  return {
    counts: {
      // Everyone takes a skill at level 1, so those games are all of them.
      games: first.filter((row) => row.level === 1).reduce((sum, row) => sum + row.games, 0),
      wins: rows<{ level: number; winCount: number }>("f")
        .filter((row) => row.level === 1)
        .reduce((sum, row) => sum + row.winCount, 0),
      items: rows<ItemRow>("i").map((row) => ({
        itemId: row.itemId,
        copy: row.instance,
        minute: row.time,
        games: row.matchCount,
      })),
      boots: rows<BootRow>("b")
        .filter((row) => row.instance === 0)
        .map((row) => ({
          itemId: row.itemId,
          minute: Math.round(row.timeAverage / 60),
          games: row.matchCount,
        })),
      first,
      maxed: skillRows(stats[`${prefix}m`]),
    },
    start: [...copies.values()].sort((a, b) => b.games - a.games),
  };
}

// Fewer games in a position than this is a week that has barely started.
const MIN_ROLE_GAMES = 10_000;

export function readRoleGames(
  stats: Record<string, unknown>,
  week: number | null
): Record<string, Record<string, number>> {
  return Object.fromEntries(
    ROLES.map((role) => {
      const rows = (stats[`p${role}`] ?? []) as Array<{ week: number; heroId: number; matchCount: number }>;
      const wanted = week ?? Math.max(...rows.map((row) => row.week));
      const games = rows.filter((row) => row.week === wanted && row.matchCount > 0);
      const total = games.reduce((sum, row) => sum + row.matchCount, 0);
      if (total < MIN_ROLE_GAMES) {
        throw new Error(`Stratz has only ${total} position ${role} games for that week. Nothing written.`);
      }
      return [role, Object.fromEntries(games.map((row) => [row.heroId, row.matchCount]))];
    })
  );
}

// Role -> hero -> games, from ranked All Pick at Archon only.
export async function fetchRoleGames(
  week: number | null
): Promise<Record<string, Record<string, number>>> {
  const stats = await stratzStats(
    ROLES.map(
      (role) => `p${role}: winWeek(take: 2, bracketIds: [${PICK_BRACKET}], positionIds: [POSITION_${role}], gameModeIds: [ALL_PICK_RANKED]) { week heroId matchCount }`
    ).join("\n")
  );
  return readRoleGames(stats, week);
}

export async function fetchLanes(
  heroIds: number[],
  week: number | null
): Promise<{ lanes: LaneRow[]; own: BuildCounts; high: BuildCounts }> {
  const lanes: LaneRow[] = [];
  const own: BuildCounts = { starts: {}, builds: {} };
  const high: BuildCounts = { starts: {}, builds: {} };
  for (let i = 0; i < heroIds.length; i += HEROES_PER_REQUEST) {
    const batch = heroIds.slice(i, i + HEROES_PER_REQUEST);
    const args = (hero: number, role: number, bracket: string) =>
      `heroId: ${hero}, ${week === null ? "" : `week: ${week}, `}bracketBasicIds: [${bracket}], positionIds: [POSITION_${role}]`;
    const stats = await stratzStats(
      batch
        .flatMap((hero) =>
          ROLES.map(
            (role) => `
            l${hero}_${role}: laneOutcome(${args(hero, role, BRACKET)}, isWith: false) { heroId2 matchCount winCount lossCount stompWinCount stompLossCount }
            ${buildFields(`o${hero}_${role}`, args(hero, role, BRACKET))}
            ${buildFields(`h${hero}_${role}`, args(hero, role, HIGH_BRACKET))}`
          )
        )
        .join("\n")
    );
    for (const hero of batch) {
      for (const role of ROLES) {
        for (const row of (stats[`l${hero}_${role}`] ?? []) as OutcomeRow[]) {
          lanes.push({
            heroId: hero,
            role,
            otherId: row.heroId2,
            games: row.matchCount,
            wins: row.winCount + row.stompWinCount,
            losses: row.lossCount + row.stompLossCount,
          });
        }
        for (const [prefix, into] of [["o", own], ["h", high]] as const) {
          const { counts, start } = readBuild(stats, `${prefix}${hero}_${role}`);
          into.builds[`${hero}-${role}`] = counts;
          into.starts[`${hero}-${role}`] = start;
        }
      }
    }
    await sleep(GAP_MS);
  }
  return { lanes, own, high };
}

const START_GOLD = 600;
// Low, so the gold gets spent. The most bought items still go in first.
const START_SHARE = 0.1;
const MIN_START_GAMES = 200;

// The usual starting items that fit in the gold you have, by how often they are bought.
export function startingItems(
  rows: StartCounts[string],
  games: number,
  role: number,
  itemById: Map<number, { key: string; info: ItemInfo }>
): string[] {
  if (games < MIN_START_GAMES) return [];
  const out: string[] = [];
  let gold = START_GOLD;
  for (const row of rows) {
    const item = itemById.get(row.itemId);
    if (item && role === OFFLANE && OFFLANE_SKIPS.has(item.key)) continue;
    if (!item || FREE.test(item.key) || item.info.cost <= 0 || row.games / games < START_SHARE) continue;
    if (item.info.cost > gold) continue;
    out.push(item.key);
    gold -= item.info.cost;
  }
  return out;
}

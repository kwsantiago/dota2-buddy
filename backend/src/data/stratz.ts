import type { ItemInfo } from "../engine/coach.js";
import type { LaneRow } from "../engine/lanes.js";

const STRATZ = "https://api.stratz.com/graphql";
const BRACKET = "CRUSADER_ARCHON";
const ROLES = [1, 2, 3, 4, 5];
const ATTEMPTS = 4;
const RETRY_MS = 5_000;
// Stays under 150 requests a minute.
const GAP_MS = 500;
const HEROES_PER_REQUEST = 4;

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
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(RETRY_MS * attempt);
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

// Hero-role key -> starting items, most bought first, one row per copy.
export type StartCounts = Record<string, Array<{ itemId: number; copy: number; games: number }>>;

export async function fetchLanes(
  heroIds: number[]
): Promise<{ lanes: LaneRow[]; starts: StartCounts }> {
  const lanes: LaneRow[] = [];
  const starts: StartCounts = {};
  for (let i = 0; i < heroIds.length; i += HEROES_PER_REQUEST) {
    const batch = heroIds.slice(i, i + HEROES_PER_REQUEST);
    const args = (hero: number, role: number) =>
      `heroId: ${hero}, bracketBasicIds: [${BRACKET}], positionIds: [POSITION_${role}]`;
    const stats = await stratzStats(
      batch
        .flatMap((hero) =>
          ROLES.map(
            (role) => `
            l${hero}_${role}: laneOutcome(${args(hero, role)}, isWith: false) { heroId2 matchCount winCount lossCount stompWinCount stompLossCount }
            s${hero}_${role}: itemStartingPurchase(${args(hero, role)}) { itemId instance matchCount }`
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
        // The same copy comes back twice when an ally sometimes hands it over.
        const copies = new Map<string, { itemId: number; copy: number; games: number }>();
        for (const row of (stats[`s${hero}_${role}`] ?? []) as StartRow[]) {
          const key = `${row.itemId}-${row.instance}`;
          const seen = copies.get(key);
          if (seen) seen.games += row.matchCount;
          else copies.set(key, { itemId: row.itemId, copy: row.instance, games: row.matchCount });
        }
        if (copies.size > 0) {
          starts[`${hero}-${role}`] = [...copies.values()].sort((a, b) => b.games - a.games);
        }
      }
    }
    await sleep(GAP_MS);
  }
  return { lanes, starts };
}

const START_GOLD = 600;
const START_SHARE = 0.3;
const MIN_START_GAMES = 200;
// Handed out for free, so they are not a choice.
const FREE = /^ward_/;

// The usual starting items that fit in the gold you have, by how often they are bought.
export function startingItems(
  rows: StartCounts[string],
  games: number,
  itemById: Map<number, { key: string; info: ItemInfo }>
): string[] {
  if (games < MIN_START_GAMES) return [];
  const out: string[] = [];
  let gold = START_GOLD;
  for (const row of rows) {
    const item = itemById.get(row.itemId);
    if (!item || FREE.test(item.key) || item.info.cost <= 0 || row.games / games < START_SHARE) continue;
    if (item.info.cost > gold) continue;
    out.push(item.key);
    gold -= item.info.cost;
  }
  return out;
}

// Crusader and Archon item builds by lane. OpenDota's public SQL set has no ranked games.

import { config } from "dotenv";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coreBuild, type ItemSample, type SampleItem } from "../engine/items.js";

const STRATZ_GRAPHQL = "https://api.stratz.com/graphql";
const BRACKET = "CRUSADER_ARCHON";
const MIN_GAMES = 100;
const MIN_ITEM_GAMES = 15;
const MAX_ITEMS = 24;

export interface StratzPurchase {
  itemId: number;
  matchCount: number;
  winCount: number;
  time?: number;
}

interface CatalogEntry {
  name: string;
  label: string;
  cost: number;
}

function stratzKey(): string | null {
  if (!process.env.STRATZ_API_KEY) {
    const envPath = join(dirname(fileURLToPath(import.meta.url)), "../../.env");
    if (existsSync(envPath)) config({ path: envPath });
  }
  const key = process.env.STRATZ_API_KEY?.trim();
  return key ? key : null;
}

function validRow(row: StratzPurchase): boolean {
  return (
    Number.isInteger(row.itemId) &&
    row.itemId > 0 &&
    row.matchCount >= 1 &&
    row.winCount >= 0 &&
    row.winCount <= row.matchCount
  );
}

// The same item comes back once per minute. Those rows are one purchase, split by timing.
function bestByItem(rows: StratzPurchase[]): Map<number, StratzPurchase> {
  const best = new Map<number, StratzPurchase & { peak: number }>();
  for (const row of rows) {
    if (!validRow(row)) continue;
    const prev = best.get(row.itemId);
    if (!prev) {
      best.set(row.itemId, { ...row, peak: row.matchCount });
      continue;
    }
    prev.matchCount += row.matchCount;
    prev.winCount += row.winCount;
    if (row.matchCount > prev.peak) {
      prev.peak = row.matchCount;
      prev.time = row.time;
    }
  }
  const out = new Map<number, StratzPurchase>();
  for (const [itemId, row] of best) {
    if (row.matchCount < MIN_ITEM_GAMES || row.winCount > row.matchCount) continue;
    out.set(itemId, { itemId, matchCount: row.matchCount, winCount: row.winCount, time: row.time });
  }
  return out;
}

export function laneSampleFromStratz(
  heroId: number,
  games: number,
  purchases: StratzPurchase[],
  boots: StratzPurchase[],
  catalog: Map<number, CatalogEntry>,
  finished: Set<number>
): ItemSample | null {
  if (games < MIN_GAMES) return null;
  const rows = bestByItem(purchases);
  for (const [itemId, row] of bestByItem(boots)) {
    const prev = rows.get(itemId);
    if (!prev || row.matchCount > prev.matchCount) rows.set(itemId, row);
  }
  const items: SampleItem[] = [];
  for (const row of rows.values()) {
    if (!finished.has(row.itemId)) continue;
    const known = catalog.get(row.itemId);
    if (!known) continue;
    const item: SampleItem = {
      itemId: row.itemId,
      name: known.name,
      label: known.label,
      cost: known.cost,
      games: row.matchCount,
      wins: row.winCount,
      withGames: row.matchCount,
      withWins: row.winCount,
    };
    if (row.time != null && row.time > 0) item.medianTime = row.time * 60;
    items.push(item);
  }
  items.sort((a, b) => b.withGames - a.withGames);
  const kept = items.slice(0, MAX_ITEMS);
  if (kept.length === 0) return null;
  return {
    heroId,
    sampleMatches: games,
    standardBuilds: [],
    items: kept,
    pairs: [],
  };
}

function positionEnum(role: number): string {
  return `POSITION_${role}`;
}

interface StratzLaneBody {
  items: StratzPurchase[];
  boots: StratzPurchase[];
  games: number;
}

async function stratzQuery(query: string): Promise<Record<string, unknown>> {
  const key = stratzKey();
  if (!key) throw new Error("no stratz key");
  const res = await fetch(STRATZ_GRAPHQL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "User-Agent": "STRATZ_API",
    },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 429) throw new Error("Stratz lane query failed (429)");
  if (!res.ok) throw new Error(`Stratz lane query failed (${res.status})`);
  const json = (await res.json()) as {
    data?: { heroStats?: Record<string, unknown> };
    errors?: Array<{ message: string }>;
  };
  if (json.errors && json.errors.length > 0) {
    throw new Error(`Stratz lane query failed: ${json.errors[0]?.message ?? "error"}`);
  }
  return json.data?.heroStats ?? {};
}

function asRows(value: unknown): StratzPurchase[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as { itemId?: number; matchCount?: number; winCount?: number; time?: number };
    if (item.itemId == null || item.matchCount == null || item.winCount == null) return [];
    return [
      {
        itemId: item.itemId,
        matchCount: item.matchCount,
        winCount: item.winCount,
        time: item.time,
      },
    ];
  });
}

function levelOneGames(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  let games = 0;
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const level = row as { level?: number; matchCount?: number };
    if (level.level === 1 && level.matchCount != null) games += level.matchCount;
  }
  return games;
}

export function stratzPositionNote(role: number): string {
  if (role === 1) return "Safelane games at Crusader and Archon.";
  if (role === 2) return "Mid games at Crusader and Archon.";
  return "Offlane games at Crusader and Archon.";
}

export function stratzWideNote(role: number): string {
  const lane =
    role === 1 ? "Safelane" : role === 2 ? "Mid" : role === 4 || role === 5 ? "Support" : "Offlane";
  return `${lane} item games were too thin, so this is what the hero buys across roles at Crusader and Archon.`;
}

function shownItems(sample: ItemSample | null): number {
  if (!sample) return 0;
  return coreBuild(sample, new Map())?.items.length ?? 0;
}

export async function fetchStratzWide(
  heroId: number,
  catalog: Map<number, CatalogEntry>,
  finished: Set<number>
): Promise<ItemSample | null> {
  if (!stratzKey()) return null;
  const stats = await stratzQuery(`{ heroStats {
    items: itemFullPurchase(heroId: ${heroId}, bracketBasicIds: [${BRACKET}], matchLimit: 0) { itemId matchCount winCount time }
    boots: itemBootPurchase(heroId: ${heroId}, bracketBasicIds: [${BRACKET}]) { itemId matchCount winCount }
    levels: abilityMinLevel(heroId: ${heroId}, bracketBasicIds: [${BRACKET}]) { level matchCount }
  } }`);
  return laneSampleFromStratz(
    heroId,
    levelOneGames(stats.levels),
    asRows(stats.items),
    asRows(stats.boots),
    catalog,
    finished
  );
}

// Null means the key is missing, so the caller should not treat it as a failed hero.
export async function fetchStratzHero(
  heroId: number,
  roles: number[],
  catalog: Map<number, CatalogEntry>,
  finished: Set<number>
): Promise<Array<{ role: number; sample: ItemSample; wide: boolean }> | null> {
  const lanes = roles.filter((role) => role === 1 || role === 2 || role === 3);
  if (lanes.length === 0) return [];
  if (!stratzKey()) return null;
  const fields = lanes
    .map((role) => {
      const pos = positionEnum(role);
      return `
        items_${role}: itemFullPurchase(heroId: ${heroId}, bracketBasicIds: [${BRACKET}], positionIds: [${pos}], matchLimit: 0) { itemId matchCount winCount time }
        boots_${role}: itemBootPurchase(heroId: ${heroId}, bracketBasicIds: [${BRACKET}], positionIds: [${pos}]) { itemId matchCount winCount }
        levels_${role}: abilityMinLevel(heroId: ${heroId}, bracketBasicIds: [${BRACKET}], positionIds: [${pos}]) { level matchCount }
      `;
    })
    .join("\n");
  const stats = await stratzQuery(`{ heroStats { ${fields} } }`);
  const out: Array<{ role: number; sample: ItemSample; wide: boolean }> = [];
  let wideSample: ItemSample | null | undefined;
  for (const role of lanes) {
    const body: StratzLaneBody = {
      items: asRows(stats[`items_${role}`]),
      boots: asRows(stats[`boots_${role}`]),
      games: levelOneGames(stats[`levels_${role}`]),
    };
    let sample = laneSampleFromStratz(heroId, body.games, body.items, body.boots, catalog, finished);
    let wide = false;
    if (shownItems(sample) < 3) {
      if (wideSample === undefined) wideSample = await fetchStratzWide(heroId, catalog, finished);
      if (wideSample && shownItems(wideSample) >= 3) {
        sample = wideSample;
        wide = true;
      }
    }
    if (sample) out.push({ role, sample, wide });
  }
  return out;
}

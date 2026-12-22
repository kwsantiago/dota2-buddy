// Ranked All Pick games from the last year, at most 2000 per hero and position. Cached on disk.
// Finished items only. Components such as Sacred Relic stay out of the list.

import { createRequire } from "node:module";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DATA_DIR, getHero, getHeroes } from "./loader.js";
import { roleShape } from "./hero_shape.js";
import { fetchStratzHero, fetchStratzWide, stratzPositionNote, stratzWideNote } from "./stratz_lanes.js";
import { coreBuild, type ItemSample, type SampleItem, type SamplePair, type StandardBuild } from "../engine/items.js";

const require = createRequire(import.meta.url);
const SAMPLE_DAYS = 365;
const SAMPLE_LIMIT = 2000;
const CACHE_MS = 24 * 60 * 60 * 1000;
const EXPLORER = "https://api.opendota.com/api/explorer?sql=";

// Bought on their own even though a later upgrade exists, or listed without parts.
const STANDALONE_IDS = new Set([1, 201, 202, 203, 204, 609]);

interface ConstantsItem {
  id?: number;
  dname?: string;
  cost?: number;
  components?: string[] | null;
}

let finishedIds: number[] | null = null;
let upgradeIndex: Map<number, number[]> | null = null;

export function itemUpgrades(): Map<number, number[]> {
  if (upgradeIndex) return upgradeIndex;
  const dir = dirname(require.resolve("dotaconstants"));
  const table = JSON.parse(readFileSync(join(dir, "build", "items.json"), "utf-8")) as Record<
    string,
    ConstantsItem
  >;
  const idByName = new Map<string, number>();
  for (const [key, item] of Object.entries(table)) {
    if (item.id) idByName.set(key, item.id);
  }
  const map = new Map<number, number[]>();
  for (const item of Object.values(table)) {
    if (!item.id) continue;
    for (const part of item.components ?? []) {
      const partId = idByName.get(part);
      if (!partId) continue;
      const parents = map.get(partId) ?? [];
      parents.push(item.id);
      map.set(partId, parents);
    }
  }
  upgradeIndex = map;
  return map;
}

export function finishedItemIds(): number[] {
  if (finishedIds) return finishedIds;
  const dir = dirname(require.resolve("dotaconstants"));
  const table = JSON.parse(
    readFileSync(join(dir, "build", "items.json"), "utf-8")
  ) as Record<string, ConstantsItem>;

  const ids: number[] = [];
  for (const [key, item] of Object.entries(table)) {
    if (key.startsWith("recipe") || !item.dname || !item.id) continue;
    if ((item.cost ?? 0) < 1000) continue;
    const created = Array.isArray(item.components) && item.components.length > 0;
    if (created || STANDALONE_IDS.has(item.id)) ids.push(item.id);
  }
  finishedIds = [...new Set(ids)].sort((a, b) => a - b);
  return finishedIds;
}

export function itemCatalog(): Map<number, { name: string; label: string; cost: number }> {
  const dir = dirname(require.resolve("dotaconstants"));
  const table = JSON.parse(
    readFileSync(join(dir, "build", "items.json"), "utf-8")
  ) as Record<string, ConstantsItem>;
  const catalog = new Map<number, { name: string; label: string; cost: number }>();
  for (const [key, item] of Object.entries(table)) {
    if (!item.id || !item.dname) continue;
    const name = key.startsWith("item_") ? key.slice(5) : key;
    catalog.set(item.id, { name, label: item.dname, cost: item.cost ?? 0 });
  }
  return catalog;
}

export function laneRoleForPosition(role: number): number | null {
  if (role === 1 || role === 2 || role === 3) return role;
  return null;
}

export function positionNote(role: number): string {
  if (role === 1) return "Safelane games. Right-click build.";
  if (role === 2) return "Mid games.";
  if (role === 3) return "Offlane games. Fighting build, not the safelane right-click build.";
  return "These games are not split between position 4 and position 5.";
}

export const PURCHASE_NOTE = "Purchase counts, not split by position.";

const PURCHASE_PHASES: Array<[string, number]> = [
  ["early_game_items", 8 * 60],
  ["mid_game_items", 18 * 60],
  ["late_game_items", 32 * 60],
];

export function popularitySample(
  heroId: number,
  body: Record<string, Record<string, number> | undefined>
): ItemSample | null {
  const finished = new Set(finishedItemIds());
  const catalog = itemCatalog();
  const best = new Map<number, { count: number; time: number }>();
  for (const [phase, time] of PURCHASE_PHASES) {
    for (const [idText, count] of Object.entries(body[phase] ?? {})) {
      const itemId = Number(idText);
      if (!Number.isInteger(itemId) || !finished.has(itemId) || count < 1) continue;
      const prev = best.get(itemId);
      if (!prev || count > prev.count) best.set(itemId, { count, time });
    }
  }
  const items: SampleItem[] = [...best.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0] - b[0])
    .slice(0, 24)
    .map(([itemId, row]) => {
      const known = catalog.get(itemId);
      return {
        itemId,
        name: known?.name ?? String(itemId),
        label: known?.label ?? String(itemId),
        cost: known?.cost ?? 0,
        games: row.count,
        wins: 0,
        withGames: row.count,
        withWins: 0,
        medianTime: row.time,
      };
    });
  if (items.length === 0) return null;
  return {
    heroId,
    sampleMatches: items[0].withGames,
    standardBuilds: [],
    items,
    pairs: [],
    countsOnly: true,
  };
}

function laneSql(laneRole: number | null): string {
  if (laneRole == null) return "";
  if (laneRole !== 1 && laneRole !== 2 && laneRole !== 3) throw new Error("Invalid lane");
  return ` AND a.lane_role=${laneRole}`;
}

export function itemSampleSql(heroId: number, laneRole: number | null): string {
  if (!Number.isInteger(heroId) || heroId < 1 || heroId > 1000) {
    throw new Error("Invalid hero");
  }
  const ids = finishedItemIds().join(",");
  const window = SAMPLE_DAYS * 86400;
  const lane = laneSql(laneRole);
  return `
WITH recent AS (
 SELECT m.match_id, a.player_slot, a.purchase, a.purchase_log,
 ARRAY[a.item_0,a.item_1,a.item_2,a.item_3,a.item_4,a.item_5] AS final_items,
 m.radiant_win=(a.player_slot<128) AS won, m.start_time
 FROM player_matches a JOIN matches m ON m.match_id=a.match_id
 WHERE a.hero_id=${heroId}${lane} AND a.purchase IS NOT NULL AND a.purchase_log IS NOT NULL
 AND m.radiant_win IS NOT NULL AND m.lobby_type=7 AND m.game_mode=22
 AND m.start_time>extract(epoch from now())-${window}
 AND (SELECT count(*) FROM player_matches p WHERE p.match_id=m.match_id)=10
 ORDER BY m.match_id DESC LIMIT ${SAMPLE_LIMIT}
), eligible AS (
 SELECT i.id AS "itemId", substring(i.name from 6) AS name,
 i.localized_name AS label, i.cost,
 count(*) AS popularity,
 count(*) FILTER(WHERE i.id=ANY(r.final_items)) AS inventory_popularity
 FROM recent r CROSS JOIN LATERAL json_each_text(r.purchase) j
 JOIN items i ON i.name='item_'||j.key
 WHERE i.id IN (${ids}) AND i.recipe=0 AND j.value::int>0
 GROUP BY i.id,i.name,i.localized_name,i.cost
), candidates AS (
 SELECT * FROM eligible ORDER BY popularity DESC,"itemId" LIMIT 24
), paths AS (
 SELECT r.match_id,r.won,array_agg(e."itemId" ORDER BY t.time,e."itemId") AS ids,
 array_agg(e."itemId" ORDER BY e."itemId") AS canonical,
 sum(ln(1+e.inventory_popularity)) AS popularity
 FROM recent r JOIN eligible e ON e."itemId"=ANY(r.final_items)
 JOIN LATERAL (SELECT min((event->>'time')::int) AS time
 FROM unnest(r.purchase_log) event WHERE event->>'key'=e.name) t ON t.time IS NOT NULL
 GROUP BY r.match_id,r.won HAVING count(*)>=5
), repeated AS (
 SELECT canonical,count(*)::int AS games,count(*) FILTER(WHERE won)::int AS wins,
 max(match_id) AS latest,max(popularity) AS popularity
 FROM paths GROUP BY canonical HAVING count(*)>=2
), common AS (
 SELECT p.ids,g.games,g.wins,g.popularity,p.match_id
 FROM repeated g JOIN paths p ON p.match_id=g.latest
 ORDER BY g.games DESC,g.popularity DESC,p.match_id DESC LIMIT 3
), standards AS (
 SELECT * FROM common UNION ALL
 SELECT p.ids,1,p.won::int,p.popularity,p.match_id
 FROM (SELECT * FROM paths ORDER BY popularity DESC,cardinality(ids) DESC,match_id DESC LIMIT 1) p
 WHERE NOT EXISTS(SELECT 1 FROM common)
), observations AS (
 SELECT r.*,c."itemId",COALESCE((r.purchase->>c.name)::int,0)>0 AS bought,
 (SELECT min((event->>'time')::int) FROM unnest(r.purchase_log) event WHERE event->>'key'=c.name) AS buy_time
 FROM recent r CROSS JOIN candidates c
), totals AS (
 SELECT "itemId",count(*)::int AS games,count(*) FILTER(WHERE won)::int AS wins,
 count(*) FILTER(WHERE bought)::int AS "withGames",
 count(*) FILTER(WHERE bought AND won)::int AS "withWins",
 percentile_cont(0.5) WITHIN GROUP (ORDER BY buy_time) FILTER (WHERE bought AND buy_time IS NOT NULL) AS "medianTime"
 FROM observations GROUP BY "itemId"
), pairs AS (
 SELECT o."itemId",p.hero_id AS "otherHeroId",
 CASE WHEN (o.player_slot<128)=(p.player_slot<128) THEN 'ally' ELSE 'enemy' END AS relation,
 count(*)::int AS games,count(*) FILTER(WHERE o.won)::int AS wins,
 count(*) FILTER(WHERE o.bought)::int AS "withGames",
 count(*) FILTER(WHERE o.bought AND o.won)::int AS "withWins"
 FROM observations o JOIN player_matches p ON p.match_id=o.match_id
 WHERE p.player_slot<>o.player_slot AND p.hero_id<>${heroId}
 GROUP BY o."itemId",p.hero_id,relation
)
SELECT json_build_object(
 'heroId',${heroId},
 'sampleMatches',(SELECT count(*)::int FROM recent),
 'standardBuilds',COALESCE((SELECT json_agg(json_build_object(
   'matches',s.games,'wins',s.wins,
   'items',(SELECT json_agg(json_build_object(
     'itemId',e."itemId",'name',e.name,'label',e.label,'cost',e.cost
   ) ORDER BY step.position)
   FROM unnest(s.ids) WITH ORDINALITY AS step(id,position)
   JOIN eligible e ON e."itemId"=step.id)
 ) ORDER BY s.games DESC,s.popularity DESC,s.match_id DESC) FROM standards s),'[]'::json),
 'items',COALESCE((SELECT json_agg(json_build_object(
   'itemId',c."itemId",'name',c.name,'label',c.label,'cost',c.cost,
   'games',t.games,'wins',t.wins,'withGames',t."withGames",'withWins',t."withWins",
   'medianTime',t."medianTime"
 ) ORDER BY c.popularity DESC) FROM candidates c JOIN totals t USING("itemId")),'[]'::json),
 'pairs',COALESCE((SELECT json_agg(json_build_object(
   'itemId',p."itemId",'otherHeroId',p."otherHeroId",'relation',p.relation,
   'games',p.games,'wins',p.wins,'withGames',p."withGames",'withWins',p."withWins"
 )) FROM pairs p),'[]'::json)
) AS data`.trim();
}

export interface SkillStep {
  level: number;
  name: string;
  games: number;
}

export interface SkillRow {
  name: string;
  icon: string;
  levels: number[];
  games: number[];
}

interface CacheFile {
  fetchedAt: string;
  source: "ranked" | "stratz";
  data: ItemSample;
  skills: SkillStep[];
  positionNote: string;
  itemQuery?: string;
}

function cacheKey(heroId: number, role: number): string {
  if (role === 4 || role === 5) return `${heroId}-support`;
  return `${heroId}-r${role}`;
}

function cachePath(heroId: number, role: number): string {
  return join(DATA_DIR, "items", `${cacheKey(heroId, role)}.json`);
}

function readCacheFile(path: string, heroId: number): CacheFile | null {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as CacheFile;
    if (parsed?.data?.heroId !== heroId || parsed.data.sampleMatches < 1) return null;
    if (!Array.isArray(parsed.skills)) parsed.skills = [];
    return parsed;
  } catch {
    return null;
  }
}

function readCache(heroId: number, role: number): CacheFile | null {
  return readCacheFile(cachePath(heroId, role), heroId);
}

function readLegacy(heroId: number): CacheFile | null {
  return readCacheFile(join(DATA_DIR, "items", `${heroId}.json`), heroId);
}

function writeCache(
  heroId: number,
  role: number,
  data: ItemSample,
  skills: SkillStep[],
  source: "ranked" | "stratz" = "ranked",
  note?: string
): string {
  const dir = join(DATA_DIR, "items");
  mkdirSync(dir, { recursive: true });
  const fetchedAt = new Date().toISOString();
  const dest = cachePath(heroId, role);
  const tmp = `${dest}.${process.pid}.tmp`;
  const written =
    note ?? (source === "stratz" ? stratzPositionNote(role) : positionNote(role));
  writeFileSync(
    tmp,
    JSON.stringify({
      fetchedAt,
      source,
      data,
      skills,
      positionNote: written,
      ...(source === "stratz" ? { itemQuery: "matchLimit0" } : {}),
    })
  );
  renameSync(tmp, dest);
  return fetchedAt;
}

export function skillOrder(
  counts: Array<{ level: number; abilityId: number; games: number }>,
  nameOf: (abilityId: number) => string | null
): SkillStep[] {
  const steps: SkillStep[] = [];
  for (let level = 1; level <= 7; level++) {
    const rows = counts.filter((row) => row.level === level && nameOf(row.abilityId));
    if (rows.length === 0) continue;
    const best = rows.reduce((top, row) => (row.games > top.games ? row : top));
    const name = nameOf(best.abilityId);
    if (!name) continue;
    steps.push({ level, name, games: best.games });
  }
  return steps;
}

let abilityDnames: Map<string, string> | null = null;
let heroAbilityOrder: Map<string, string[]> | null = null;

function abilityDname(internal: string): string | null {
  if (!abilityDnames) {
    const abilities = JSON.parse(
      readFileSync(join(dirname(require.resolve("dotaconstants")), "build", "abilities.json"), "utf-8")
    ) as Record<string, { dname?: string }>;
    abilityDnames = new Map();
    for (const [name, row] of Object.entries(abilities)) {
      if (row?.dname) abilityDnames.set(name, row.dname);
    }
  }
  return abilityDnames.get(internal) ?? null;
}

function abilityOrder(heroName: string): string[] {
  if (!heroAbilityOrder) {
    const raw = JSON.parse(
      readFileSync(
        join(dirname(require.resolve("dotaconstants")), "build", "hero_abilities.json"),
        "utf-8"
      )
    ) as Record<string, { abilities?: string[] }>;
    heroAbilityOrder = new Map();
    for (const [name, row] of Object.entries(raw)) {
      heroAbilityOrder.set(
        name,
        (row.abilities ?? []).filter((ability) => ability && ability !== "generic_hidden")
      );
    }
  }
  return heroAbilityOrder.get(heroName) ?? [];
}

const SKILL_MIN_GAMES = 30;

function skillRow(
  name: string,
  icon: string,
  row: { levels: number[]; games: number[] }
): SkillRow {
  const order = row.levels.map((level, index) => ({ level, games: row.games[index] ?? 0 }));
  order.sort((a, b) => a.level - b.level);
  return {
    name,
    icon,
    levels: order.map((step) => step.level),
    games: order.map((step) => step.games),
  };
}

// Ability icons in the hero's real order, with the levels that get a point.
// A level backed by fewer than 30 games is left out.
export function skillRows(heroId: number, skills: SkillStep[]): SkillRow[] {
  skills = skills.filter((step) => step.games >= SKILL_MIN_GAMES);
  const grouped = new Map<string, { levels: number[]; games: number[] }>();
  for (const step of skills) {
    const row = grouped.get(step.name) ?? { levels: [], games: [] };
    row.levels.push(step.level);
    row.games.push(step.games);
    grouped.set(step.name, row);
  }
  const hero = getHero(heroId);
  const order = hero ? abilityOrder(hero.name) : [];
  const used = new Set<string>();
  const rows: SkillRow[] = [];
  for (const internal of order) {
    const name = abilityDname(internal);
    if (!name || !grouped.has(name) || used.has(name)) continue;
    used.add(name);
    rows.push(skillRow(name, internal, grouped.get(name)!));
  }
  for (const [name, row] of grouped) {
    if (used.has(name)) continue;
    rows.push(skillRow(name, "", row));
  }
  return rows;
}

let abilityNames: Map<number, string> | null = null;

function abilityName(abilityId: number): string | null {
  if (!abilityNames) {
    const dir = dirname(require.resolve("dotaconstants"));
    const ids = JSON.parse(readFileSync(join(dir, "build", "ability_ids.json"), "utf-8")) as Record<
      string,
      string
    >;
    const abilities = JSON.parse(
      readFileSync(join(dir, "build", "abilities.json"), "utf-8")
    ) as Record<string, { dname?: string }>;
    abilityNames = new Map();
    for (const [id, internal] of Object.entries(ids)) {
      if (!internal || internal.includes("special_bonus")) continue;
      const dname = abilities[internal]?.dname;
      if (dname) abilityNames.set(Number(id), dname);
    }
  }
  return abilityNames.get(abilityId) ?? null;
}

function skillSql(heroId: number, laneRole: number | null): string {
  const window = SAMPLE_DAYS * 86400;
  return `
SELECT u.ord::int AS level, u.ability::int AS ability_id, count(*)::int AS games
FROM (
 SELECT a.ability_upgrades_arr
 FROM player_matches a JOIN matches m ON m.match_id=a.match_id
 WHERE a.hero_id=${heroId}${laneSql(laneRole)} AND a.ability_upgrades_arr IS NOT NULL
 AND m.lobby_type=7 AND m.game_mode=22 AND m.radiant_win IS NOT NULL
 AND m.start_time>extract(epoch from now())-${window}
 ORDER BY m.match_id DESC LIMIT 400
) s
CROSS JOIN LATERAL unnest(s.ability_upgrades_arr) WITH ORDINALITY AS u(ability, ord)
WHERE u.ord <= 7
GROUP BY 1, 2`.trim();
}

function asTime(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= -120 && n <= 20000 ? n : undefined;
}

function asInt(v: unknown, max: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null;
}

function asCounts(v: Record<string, unknown>, gamesMax: number) {
  const games = asInt(v.games, gamesMax);
  const wins = asInt(v.wins, gamesMax);
  const withGames = asInt(v.withGames, gamesMax);
  const withWins = asInt(v.withWins, gamesMax);
  if (games == null || wins == null || withGames == null || withWins == null) return null;
  if (wins > games || withGames > games || withWins > withGames || withWins > wins) return null;
  if (wins - withWins > games - withGames) return null;
  return { games, wins, withGames, withWins };
}

export function parseItemSample(raw: unknown, heroId: number): ItemSample {
  if (!raw || typeof raw !== "object") throw new Error("Item sample missing");
  const row = raw as Record<string, unknown>;
  if (row.heroId !== heroId) throw new Error("Item sample hero mismatch");
  const sampleMatches = asInt(row.sampleMatches, SAMPLE_LIMIT);
  if (sampleMatches == null) throw new Error("Item sample size invalid");

  const items: SampleItem[] = [];
  if (!Array.isArray(row.items) || row.items.length > 24) throw new Error("Item list invalid");
  for (const entry of row.items) {
    if (!entry || typeof entry !== "object") throw new Error("Item list invalid");
    const item = entry as Record<string, unknown>;
    const counts = asCounts(item, SAMPLE_LIMIT);
    const itemId = asInt(item.itemId, 10000);
    if (!counts || itemId == null || itemId < 1 || counts.games !== sampleMatches) {
      throw new Error("Item list invalid");
    }
    if (typeof item.name !== "string" || typeof item.label !== "string") {
      throw new Error("Item list invalid");
    }
    const medianTime = asTime(item.medianTime);
    items.push({
      itemId,
      name: item.name,
      label: item.label,
      cost: asInt(item.cost, 100000) ?? 0,
      ...(medianTime == null ? {} : { medianTime }),
      ...counts,
    });
  }

  const pairs: SamplePair[] = [];
  if (!Array.isArray(row.pairs) || row.pairs.length > 48000) throw new Error("Item pairs invalid");
  const known = new Set(items.map((item) => item.itemId));
  for (const entry of row.pairs) {
    if (!entry || typeof entry !== "object") throw new Error("Item pairs invalid");
    const pair = entry as Record<string, unknown>;
    const counts = asCounts(pair, SAMPLE_LIMIT);
    const itemId = asInt(pair.itemId, 10000);
    const otherHeroId = asInt(pair.otherHeroId, 1000);
    if (!counts || itemId == null || !known.has(itemId) || otherHeroId == null || otherHeroId < 1) {
      throw new Error("Item pairs invalid");
    }
    if (pair.relation !== "enemy" && pair.relation !== "ally") throw new Error("Item pairs invalid");
    pairs.push({ itemId, otherHeroId, relation: pair.relation, ...counts });
  }

  const standardBuilds: StandardBuild[] = [];
  if (!Array.isArray(row.standardBuilds) || row.standardBuilds.length > 3) {
    throw new Error("Item builds invalid");
  }
  for (const entry of row.standardBuilds) {
    if (!entry || typeof entry !== "object") throw new Error("Item builds invalid");
    const build = entry as Record<string, unknown>;
    const matches = asInt(build.matches, SAMPLE_LIMIT);
    const wins = asInt(build.wins, SAMPLE_LIMIT);
    if (matches == null || wins == null || wins > matches || !Array.isArray(build.items)) {
      throw new Error("Item builds invalid");
    }
    const buildItems = build.items.map((piece) => {
      if (!piece || typeof piece !== "object") throw new Error("Item builds invalid");
      const item = piece as Record<string, unknown>;
      const itemId = asInt(item.itemId, 10000);
      if (itemId == null || typeof item.name !== "string" || typeof item.label !== "string") {
        throw new Error("Item builds invalid");
      }
      return { itemId, name: item.name, label: item.label, cost: asInt(item.cost, 100000) ?? 0 };
    });
    standardBuilds.push({ matches, wins, items: buildItems });
  }

  return { heroId, sampleMatches, standardBuilds, items, pairs };
}

let openDotaBlockedUntil = 0;

function blockOpenDota(): void {
  openDotaBlockedUntil = Date.now() + 10 * 60 * 1000;
}

function openDotaBlocked(): boolean {
  return Date.now() < openDotaBlockedUntil;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSample(heroId: number, laneRole: number | null): Promise<ItemSample> {
  if (openDotaBlocked()) throw new Error("OpenDota item query failed (429)");
  const sql = itemSampleSql(heroId, laneRole);
  const res = await fetch(EXPLORER + encodeURIComponent(sql), {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 429) {
    blockOpenDota();
    throw new Error("OpenDota item query failed (429)");
  }
  if (!res.ok) throw new Error(`OpenDota item query failed (${res.status})`);
  const body = (await res.json()) as { err?: string; rows?: Array<{ data?: unknown }> };
  if (body.err || body.rows?.length !== 1) throw new Error("OpenDota item query failed");
  return parseItemSample(body.rows[0]?.data, heroId);
}

interface StoredSample {
  sample: ItemSample;
  skills: SkillStep[];
}

const inflight = new Map<string, Promise<StoredSample>>();
let activeFetches = 0;
const fetchWaiters: Array<() => void> = [];

function takeFetchSlot(): Promise<void> {
  if (activeFetches < 1) {
    activeFetches += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    fetchWaiters.push(() => {
      activeFetches += 1;
      resolve();
    });
  });
}

function releaseFetchSlot(): void {
  // One league query at a time. A gap keeps the next hero off a 429.
  setTimeout(() => {
    activeFetches -= 1;
    const next = fetchWaiters.shift();
    if (next) next();
  }, 2000);
}

function isFresh(cached: CacheFile | null): cached is CacheFile {
  if (cached == null || cached.data.sampleMatches < 1) return false;
  if (Date.now() - Date.parse(cached.fetchedAt) >= CACHE_MS) return false;
  const note = cached.positionNote;
  if (typeof note === "string" && note.includes("Legend and Ancient")) return false;
  if (cached.source === "stratz" && cached.itemQuery !== "matchLimit0") return false;
  return cached.source === "ranked" || (typeof note === "string" && note.length > 0);
}

// Page views only read the daily file. They never call out.
export function loadItemSample(
  heroId: number,
  role: number
): { sample: ItemSample; skills: SkillStep[]; positionNote: string; fetchedAt: string; stale: boolean } | null {
  const cached = readCache(heroId, role);
  const legacy = readLegacy(heroId);
  const chosen =
    cached && cached.data.sampleMatches >= 100
      ? cached
      : legacy && (!cached || legacy.data.sampleMatches > cached.data.sampleMatches)
        ? legacy
        : cached;
  if (!chosen) return null;
  return {
    sample: chosen.data,
    skills: chosen.skills,
    positionNote: chosen.positionNote || positionNote(role),
    fetchedAt: chosen.fetchedAt,
    stale: !isFresh(chosen),
  };
}

async function fetchSkills(heroId: number, laneRole: number | null): Promise<SkillStep[]> {
  if (openDotaBlocked()) throw new Error("OpenDota skill query failed (429)");
  const sql = skillSql(heroId, laneRole);
  const res = await fetch(EXPLORER + encodeURIComponent(sql), {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 429) {
    blockOpenDota();
    throw new Error("OpenDota skill query failed (429)");
  }
  if (!res.ok) throw new Error(`OpenDota skill query failed (${res.status})`);
    const body = (await res.json()) as {
      err?: string;
      rows?: Array<{ level: number; ability_id: number; games: number }>;
    };
  if (body.err || !Array.isArray(body.rows)) throw new Error("OpenDota skill query failed");
  return skillOrder(
    body.rows.map((row) => ({
      level: row.level,
      abilityId: row.ability_id,
      games: row.games,
    })),
    abilityName
  );
}

async function fetchAndStore(heroId: number, role: number): Promise<StoredSample> {
  const key = cacheKey(heroId, role);
  let task = inflight.get(key);
  if (!task) {
    task = (async () => {
      await takeFetchSlot();
      try {
        const lane = laneRoleForPosition(role);
        const sample = await fetchSample(heroId, lane);
        const skills = await fetchSkills(heroId, lane);
        return { sample, skills };
      } finally {
        releaseFetchSlot();
        inflight.delete(key);
      }
    })();
    inflight.set(key, task);
  }
  const stored = await task;
  if (stored.sample.sampleMatches < 1) {
    throw new Error("OpenDota item query returned no games");
  }
  writeCache(heroId, role, stored.sample, stored.skills);
  return stored;
}

export async function ensureItemSample(heroId: number, role: number) {
  const cached = loadItemSample(heroId, role);
  if (cached && !cached.stale) return cached;
  if (cached && openDotaBlocked()) return cached;
  try {
    await fetchAndStore(heroId, role);
  } catch {
    return cached;
  }
  return loadItemSample(heroId, role);
}

const FIRST_BUILDS: Array<[number, number]> = [
  [102, 3],
  [43, 3],
  [42, 3],
  [42, 1],
  [104, 3],
  [16, 3],
  [55, 3],
  [95, 1],
  [32, 1],
  [32, 2],
  [35, 2],
  [114, 2],
  [2, 3],
];

function buildList(first: Array<[number, number]>, rest: boolean): Array<{ heroId: number; role: number }> {
  const seen = new Set<string>();
  const out: Array<{ heroId: number; role: number }> = [];
  const add = (heroId: number, role: number) => {
    if (role < 1 || role > 3) return;
    const key = `${heroId}-${role}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ heroId, role });
  };
  for (const [heroId, role] of first) add(heroId, role);
  if (!rest) return out;
  for (const hero of getHeroes()) {
    for (const role of pickerRoles(hero)) add(hero.id, role);
  }
  return out;
}

function pickerRoles(hero: { id: number; positions: number[] }): number[] {
  const roles = new Set(hero.positions.filter((role) => role >= 1 && role <= 5));
  for (const role of [1, 2, 3, 4, 5]) {
    if (roleShape(hero.id, role)) roles.add(role);
  }
  return [...roles].sort((a, b) => a - b);
}

export function priorityBuilds(): Array<{ heroId: number; role: number }> {
  return buildList(FIRST_BUILDS, false);
}

export function dailyBuilds(): Array<{ heroId: number; role: number }> {
  return buildList(FIRST_BUILDS, true);
}

function heroHasItemFile(heroId: number): boolean {
  if (readLegacy(heroId)) return true;
  for (const role of [1, 2, 3, 4]) {
    if (readCache(heroId, role)) return true;
  }
  return false;
}

function writePopularity(heroId: number, data: ItemSample): void {
  const dir = join(DATA_DIR, "items");
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, `${heroId}.json`);
  const tmp = `${dest}.${process.pid}.tmp`;
  writeFileSync(
    tmp,
    JSON.stringify({
      fetchedAt: new Date().toISOString(),
      source: "purchases",
      data,
      skills: [],
      positionNote: PURCHASE_NOTE,
    })
  );
  renameSync(tmp, dest);
}

async function fetchPopularity(heroId: number): Promise<ItemSample | null> {
  if (openDotaBlocked()) throw new Error("OpenDota item popularity failed (429)");
  const res = await fetch(`https://api.opendota.com/api/heroes/${heroId}/itemPopularity`, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 429) {
    blockOpenDota();
    throw new Error("OpenDota item popularity failed (429)");
  }
  if (!res.ok) throw new Error(`OpenDota item popularity failed (${res.status})`);
  const body = (await res.json()) as Record<string, Record<string, number> | undefined>;
  return popularitySample(heroId, body);
}

export async function fillMissingPurchaseBuilds(
  heroIds: number[]
): Promise<{ saved: number; empty: number; failed: number }> {
  let saved = 0;
  let empty = 0;
  let failed = 0;
  for (const heroId of heroIds) {
    if (heroHasItemFile(heroId)) continue;
    try {
      const sample = await fetchPopularity(heroId);
      if (!sample) {
        empty += 1;
        continue;
      }
      writePopularity(heroId, sample);
      saved += 1;
      console.log(`[items] purchase counts saved for hero ${heroId}`);
    } catch (e) {
      failed += 1;
      const message = e instanceof Error ? e.message : String(e);
      console.error(`[items] hero ${heroId} purchase counts failed:`, message);
      if (message.includes("429")) break;
    }
    await sleep(400);
  }
  return { saved, empty, failed };
}

async function refreshStaleSupportBuilds(): Promise<{ saved: number; failed: number }> {
  const catalog = itemCatalog();
  const finished = new Set(finishedItemIds());
  let saved = 0;
  let failed = 0;
  for (const hero of getHeroes()) {
    const roles = pickerRoles(hero).filter((role) => role === 4 || role === 5);
    if (roles.length === 0) continue;
    const cached = readCache(hero.id, roles[0]);
    if (cached && isFresh(cached) && cached.source === "stratz") continue;
    try {
      const wide = await fetchStratzWide(hero.id, catalog, finished);
      if (!wide) {
        failed += 1;
        continue;
      }
      writeCache(hero.id, roles[0], wide, cached?.skills ?? [], "stratz", stratzWideNote(roles[0]));
      saved += 1;
      console.log(`[items] support saved for hero ${hero.id} (${wide.sampleMatches} games)`);
    } catch (e) {
      failed += 1;
      const message = e instanceof Error ? e.message : String(e);
      console.error(`[items] hero ${hero.id} support fetch failed:`, message);
      if (message.includes("429")) break;
    }
    await sleep(600);
  }
  return { saved, failed };
}

async function fillMissingStratzLanes(
  pairs: Array<{ heroId: number; role: number }>
): Promise<{ saved: number; failed: number }> {
  const byHero = new Map<number, number[]>();
  for (const { heroId, role } of pairs) {
    if (role < 1 || role > 3) continue;
    const cached = readCache(heroId, role);
    if (cached && isFresh(cached) && cached.source === "stratz") continue;
    const roles = byHero.get(heroId) ?? [];
    if (!roles.includes(role)) roles.push(role);
    byHero.set(heroId, roles);
  }
  if (byHero.size === 0) return { saved: 0, failed: 0 };
  const catalog = itemCatalog();
  const finished = new Set(finishedItemIds());
  let saved = 0;
  let failed = 0;
  let missingKey = false;
  for (const [heroId, roles] of byHero) {
    if (missingKey) break;
    try {
      const lanes = await fetchStratzHero(heroId, roles, catalog, finished);
      if (lanes == null) {
        missingKey = true;
        console.error("[items] lane builds skipped, no Stratz key");
        break;
      }
      for (const lane of lanes) {
        writeCache(
          heroId,
          lane.role,
          lane.sample,
          [],
          "stratz",
          lane.wide ? stratzWideNote(lane.role) : undefined
        );
        saved += 1;
        console.log(
          `[items] lane saved for hero ${heroId} role ${lane.role} (${lane.sample.sampleMatches} games)`
        );
      }
    } catch (e) {
      failed += roles.length;
      const message = e instanceof Error ? e.message : String(e);
      console.error(`[items] hero ${heroId} lane fetch failed:`, message);
      if (message.includes("429")) break;
    }
    await sleep(600);
  }
  return { saved, failed };
}

// A lane file with only boots still leaves a hole. Fill it from that hero's own
// games across roles, and say so on the card.
export async function repairThinLaneFiles(): Promise<{
  filled: number;
  stillThin: string[];
  failed: number;
}> {
  const upgrades = itemUpgrades();
  const pending = new Map<number, number[]>();
  for (const hero of getHeroes()) {
    for (const role of pickerRoles(hero)) {
      if (role < 1 || role > 5) continue;
      const loaded = loadItemSample(hero.id, role);
      const count = loaded ? (coreBuild(loaded.sample, upgrades)?.items.length ?? 0) : 0;
      const games = loaded?.sample.sampleMatches ?? 0;
      if (count >= 3 && games >= 100) continue;
      const roles = pending.get(hero.id) ?? [];
      roles.push(role);
      pending.set(hero.id, roles);
    }
  }
  const catalog = itemCatalog();
  const finished = new Set(finishedItemIds());
  let filled = 0;
  let failed = 0;
  const stillThin: string[] = [];
  for (const [heroId, roles] of pending) {
    try {
      const wide = await fetchStratzWide(heroId, catalog, finished);
      const count = wide ? (coreBuild(wide, upgrades)?.items.length ?? 0) : 0;
      if (!wide || count < 3) {
        stillThin.push(`${heroId} role ${roles.join(",")}`);
        await sleep(600);
        continue;
      }
      const written = new Set<string>();
      for (const role of roles) {
        const key = cacheKey(heroId, role);
        if (written.has(key)) continue;
        const existing = readCache(heroId, role);
        writeCache(heroId, role, wide, existing?.skills ?? [], "stratz", stratzWideNote(role));
        written.add(key);
        filled += 1;
        console.log(
          `[items] wide build saved for hero ${heroId} role ${role} (${wide.sampleMatches} games)`
        );
      }
    } catch (e) {
      failed += roles.length;
      const message = e instanceof Error ? e.message : String(e);
      console.error(`[items] hero ${heroId} wide build failed:`, message);
      if (message.includes("429")) break;
    }
    await sleep(600);
  }
  return { filled, stillThin, failed };
}

export async function refreshStaleItemSamples(
  pairs: Array<{ heroId: number; role: number }>
): Promise<{ fetched: number; skipped: number; failed: number }> {
  const repaired = await repairThinLaneFiles();
  if (repaired.stillThin.length > 0) {
    console.error(`[items] still thin: ${repaired.stillThin.join("; ")}`);
  }
  const lanes = await fillMissingStratzLanes(pairs);
  const supports = await refreshStaleSupportBuilds();
  let fetched = lanes.saved + repaired.filled + supports.saved;
  let skipped = 0;
  let failed = lanes.failed + repaired.failed + supports.failed;
  const seen = new Set<number>();
  for (const { heroId, role } of pairs) {
    if (isFresh(readCache(heroId, role))) {
      skipped += 1;
      continue;
    }
    if (!readCache(heroId, role) && !readLegacy(heroId)) {
      if (seen.has(heroId)) {
        skipped += 1;
        continue;
      }
      seen.add(heroId);
      const filled = await fillMissingPurchaseBuilds([heroId]);
      fetched += filled.saved;
      failed += filled.failed + filled.empty;
      if (openDotaBlocked()) break;
      continue;
    }
    if (!readCache(heroId, role) && readLegacy(heroId)) {
      skipped += 1;
      continue;
    }
    try {
      await fetchAndStore(heroId, role);
      fetched += 1;
      console.log(`[items] saved hero ${heroId} role ${role}`);
    } catch (e) {
      failed += 1;
      const message = e instanceof Error ? e.message : String(e);
      console.error(`[items] hero ${heroId} role ${role} failed:`, message);
      if (message.includes("429")) break;
    }
  }
  return { fetched, skipped, failed };
}

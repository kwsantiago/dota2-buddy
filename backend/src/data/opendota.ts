// OpenDota's public database. Ranked drafts carry the rank and both lineups, and
// league games carry the full purchase and skill logs. No key needed.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { HeroMetaTable, MatchupTable } from "../types.js";
import type { LaneGame } from "../engine/answers.js";
import type { LeagueGame } from "../engine/coach.js";

const EXPLORER = "https://api.opendota.com/api/explorer?sql=";
const ATTEMPTS = 5;
const RETRY_MS = 8_000;
// The limit is counted per minute.
const RATE_LIMIT_MS = 61_000;

// About two weeks. Six slices keep each query a few seconds long.
const SLICES = 6;
const SLICE_IDS = 5_500_000;
// Crusader and Archon, Legend and Ancient, Divine and Immortal. What a matchup adds
// is the same at every rank, and all of them together predicted held-out Archon games
// better than Archon and Crusader did alone. Split so each query stays short.
const TIERS = [
  [30, 50],
  [50, 70],
  [70, 90],
];
const MIN_DURATION = 900;
const LEAGUE_DAYS = 90;

async function explore<T>(sql: string): Promise<T[]> {
  let last = "";
  let wait = 0;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    wait = RETRY_MS;
    try {
      const res = await fetch(EXPLORER + encodeURIComponent(sql), {
        headers: { "User-Agent": "dota2-buddy/0.1" },
        signal: AbortSignal.timeout(55_000),
      });
      if (res.status === 429) {
        console.log("     OpenDota asked us to slow down, waiting a minute…");
        wait = RATE_LIMIT_MS;
      }
      const body = (await res.json()) as { rows?: T[]; err?: string; error?: string };
      if (res.ok && Array.isArray(body.rows)) return body.rows;
      last = `${res.status} ${body.err ?? body.error ?? ""}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`OpenDota query failed: ${last}`);
}

function patchStarts(): number[] {
  const require = createRequire(import.meta.url);
  const path = join(dirname(require.resolve("dotaconstants")), "build", "patch.json");
  const patches = JSON.parse(readFileSync(path, "utf-8")) as Array<{ date: string }>;
  return patches.map((patch) => Math.floor(Date.parse(patch.date) / 1000)).sort((a, b) => a - b);
}

// Counts from before the current patch describe a different game.
export function patchStart(): number {
  return patchStarts().at(-1)!;
}

type PairCount = [a: number, b: number, games: number, wins: number];

export interface DraftTables {
  matchups: MatchupTable;
  allies: MatchupTable;
  meta: HeroMetaTable;
  games: number;
}

function add(table: MatchupTable, a: number, b: number, games: number, wins: number): void {
  const row = ((table[a] ??= {})[b] ??= { gamesPlayed: 0, wins: 0, winRate: 0 });
  row.gamesPlayed += games;
  row.wins += wins;
  row.winRate = row.wins / row.gamesPlayed;
}

// These become object keys and rates, so anything but plain counts is dropped.
function validPair(a: number, b: number, games: number, wins: number): boolean {
  return (
    [a, b, games, wins].every(Number.isInteger) &&
    a > 0 && b > 0 && a !== b && games > 0 && wins >= 0 && wins <= games
  );
}

// `versus` is radiant hero, dire hero, radiant wins. `together` is each pair once, a < b.
export function draftTables(versus: PairCount[], together: PairCount[]): DraftTables {
  const matchups: MatchupTable = {};
  const allies: MatchupTable = {};
  const meta: HeroMetaTable = {};
  let pairs = 0;
  for (const [a, b, games, wins] of versus) {
    if (!validPair(a, b, games, wins)) continue;
    add(matchups, a, b, games, wins);
    add(matchups, b, a, games, games - wins);
    pairs += games;
  }
  for (const [a, b, games, wins] of together) {
    if (!validPair(a, b, games, wins)) continue;
    add(allies, a, b, games, wins);
    add(allies, b, a, games, wins);
  }
  for (const [id, row] of Object.entries(matchups)) {
    let games = 0;
    let wins = 0;
    for (const cell of Object.values(row)) {
      games += cell.gamesPlayed;
      wins += cell.wins;
    }
    // Five enemies a game, so the sums hold every game five times.
    meta[Number(id)] = { pickRate: Math.round(games / 5), winRate: wins / games };
  }
  return { matchups, allies, meta, games: Math.round(pairs / 25) };
}

export async function fetchDraftTables(): Promise<DraftTables> {
  const [newest] = await explore<{ id: string | number }>(
    "SELECT max(match_id) AS id FROM public_matches"
  );
  const top = Number(newest?.id);
  if (!Number.isSafeInteger(top)) throw new Error("OpenDota returned no ranked games");

  const versus: PairCount[] = [];
  const together: PairCount[] = [];
  for (let part = 0; part < SLICES * TIERS.length; part++) {
    const to = top - Math.floor(part / TIERS.length) * SLICE_IDS;
    const [minTier, maxTier] = TIERS[part % TIERS.length];
    const games = `SELECT radiant_win, radiant_team, dire_team FROM public_matches
      WHERE match_id > ${to - SLICE_IDS} AND match_id <= ${to} AND start_time >= ${patchStart()}
      AND lobby_type = 7 AND game_mode = 22 AND duration > ${MIN_DURATION}
      AND avg_rank_tier >= ${minTier} AND avg_rank_tier < ${maxTier}`;
    const [across] = await explore<{ rows: PairCount[] | null }>(
      `SELECT json_agg(json_build_array(a, b, g, w)) AS rows FROM (
        SELECT a, b, count(*)::int g, sum(radiant_win::int)::int w FROM (${games}) m
        CROSS JOIN LATERAL unnest(radiant_team) a CROSS JOIN LATERAL unnest(dire_team) b
        GROUP BY 1, 2) x`
    );
    const [same] = await explore<{ rows: PairCount[] | null }>(
      `SELECT json_agg(json_build_array(a, b, g, w)) AS rows FROM (
        SELECT a, b, count(*)::int g, sum(won::int)::int w FROM (
          SELECT radiant_win AS won, radiant_team AS team FROM (${games}) r
          UNION ALL SELECT NOT radiant_win, dire_team FROM (${games}) d) t
        CROSS JOIN LATERAL unnest(team) a CROSS JOIN LATERAL unnest(team) b
        WHERE a < b GROUP BY 1, 2) x`
    );
    versus.push(...(across?.rows ?? []));
    together.push(...(same?.rows ?? []));
    console.log(`     part ${part + 1}/${SLICES * TIERS.length}`);
  }
  return draftTables(versus, together);
}

// In each side lane the top farmer is the core and the next one is the support:
// position 5 beside the carry, position 4 beside the offlaner.
export async function fetchLeagueGames(): Promise<LeagueGame[]> {
  const patch = patchStart();
  const since = Math.min(patch, Math.floor(Date.now() / 1000) - LEAGUE_DAYS * 86_400);
  const rows = await explore<{ game: LeagueGame }>(
    `WITH laners AS (
      SELECT a.match_id, a.player_slot, a.hero_id, a.lane_role, a.purchase_log, a.ability_upgrades_arr,
        (a.player_slot < 128) = m.radiant_win AS won,
        m.start_time >= ${patch} AS current,
        row_number() OVER (
          PARTITION BY a.match_id, (a.player_slot < 128), a.lane_role ORDER BY a.gold_per_min DESC
        ) AS farm
      FROM player_matches a JOIN matches m ON m.match_id = a.match_id
      WHERE m.start_time >= ${since} AND a.lane_role IN (1, 2, 3) AND a.purchase_log IS NOT NULL)
    SELECT json_build_object(
      'hero', c.hero_id, 'current', c.current, 'won', c.won,
      'role', CASE WHEN c.farm = 1 THEN c.lane_role WHEN c.lane_role = 1 THEN 5 ELSE 4 END,
      'buys', (SELECT json_agg(json_build_array(e->>'key', (e->>'time')::int)) FROM unnest(c.purchase_log) e),
      'skills', array_to_json(c.ability_upgrades_arr[1:12]),
      'enemies', (SELECT json_agg(json_build_array(p.hero_id, p.lane_role)) FROM player_matches p
        WHERE p.match_id = c.match_id AND (p.player_slot < 128) <> (c.player_slot < 128))
    ) AS game FROM laners c WHERE c.farm = 1 OR (c.farm = 2 AND c.lane_role <> 2)`
  );
  // These become object keys, so anything but plain ids is dropped.
  return rows
    .map((row) => row.game)
    .filter((game) => Number.isInteger(game?.hero) && Number.isInteger(game?.role));
}

const YEAR_CHUNKS = 24;
const CHUNK_SECONDS = Math.floor((365 * 86_400) / YEAR_CHUNKS);
const STARTERS = [
  "magic_stick", "ring_of_protection", "orb_of_venom", "blight_stone", "boots", "gauntlets",
  "circlet", "slippers", "mantle", "quelling_blade", "faerie_fire", "enchanted_mango",
];

type YearRow = [
  hero: number,
  role: number,
  time: number,
  items: string[] | null,
  start: string[] | null,
  enemies: Array<[number, number | null]> | null,
];

// A year of cores, with only the items that matter, for what changes against whom.
export async function fetchYear(finished: string[]): Promise<LaneGame[]> {
  const starts = patchStarts();
  const list = (keys: string[]) =>
    keys.filter((key) => /^[a-z0-9_]+$/.test(key)).map((key) => `'${key}'`).join(",");
  const now = Math.floor(Date.now() / 1000);
  const out: LaneGame[] = [];
  for (let chunk = 0; chunk < YEAR_CHUNKS; chunk++) {
    const to = now - chunk * CHUNK_SECONDS;
    const [found] = await explore<{ rows: YearRow[] | null }>(
      `WITH cores AS (
        SELECT DISTINCT ON (a.match_id, (a.player_slot < 128), a.lane_role)
          a.match_id, a.player_slot, a.hero_id, a.lane_role, a.purchase_log, m.start_time
        FROM player_matches a JOIN matches m ON m.match_id = a.match_id
        WHERE m.start_time > ${to - CHUNK_SECONDS} AND m.start_time <= ${to}
          AND a.lane_role IN (1, 2, 3) AND a.purchase_log IS NOT NULL
        ORDER BY a.match_id, (a.player_slot < 128), a.lane_role, a.gold_per_min DESC)
      SELECT json_agg(json_build_array(c.hero_id, c.lane_role, c.start_time,
        (SELECT json_agg(DISTINCT e->>'key') FROM unnest(c.purchase_log) e WHERE e->>'key' IN (${list(finished)})),
        (SELECT json_agg(DISTINCT e->>'key') FROM unnest(c.purchase_log) e
          WHERE (e->>'time')::int <= 0 AND e->>'key' IN (${list(STARTERS)})),
        (SELECT json_agg(json_build_array(p.hero_id, p.lane_role)) FROM player_matches p
          WHERE p.match_id = c.match_id AND (p.player_slot < 128) <> (c.player_slot < 128)))) AS rows
      FROM cores c`
    );
    for (const [hero, role, time, items, start, enemies] of found?.rows ?? []) {
      if (!Number.isInteger(hero) || !Number.isInteger(role)) continue;
      out.push({
        hero,
        role,
        era: starts.filter((at) => at <= time).length,
        items: items ?? [],
        start: start ?? [],
        enemies: (enemies ?? []).filter(([id]) => Number.isInteger(id) && id > 0),
      });
    }
    console.log(`     part ${chunk + 1}/${YEAR_CHUNKS}`);
  }
  return out;
}

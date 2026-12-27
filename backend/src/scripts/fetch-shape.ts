// Lane, scale, and impact for every hero, from Crusader and Archon games.
// Real lane results by opponent and starting items go to lanes.json. The lane score
// here is net worth at 10 minutes, used only when that file is missing.
// Scale compares games still going at 35 minutes with the games that ended
// after minute 15 and before then. A hero scales when the long game is not
// worse by more than a point, or is still won at least half the time.
// Impact is the best of tower damage, hero damage, disable time, and stun time in the long games.
// Role win rate is games in that role that reached minute 15.
import "dotenv/config";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { ITEM_BY_ID, ITEMS, isSkill } from "../data/coach.js";
import { patchStart } from "../data/opendota.js";
import { fetchLanes, fetchRoleGames, statsWeek, startingItems, stratzStats, type BuildCounts } from "../data/stratz.js";
import { reloadRunningApp } from "./reload.js";
import { rankedBuild } from "../engine/ranked_build.js";
import { laneTable } from "../engine/lanes.js";
import { rankScore } from "../engine/rank.js";
import { laneScores } from "../engine/lane.js";
import { shapesByRole, type RoleSample } from "../engine/role_shape.js";
import { scaleScores, type ScaleSample } from "../engine/scale.js";

const require = createRequire(import.meta.url);
const heroes = JSON.parse(
  readFileSync(join(dirname(require.resolve("dotaconstants")), "build", "heroes.json"), "utf8")
) as Record<string, { id: number }>;

// Fewer heroes than this means a failed fetch, not a smaller game.
const MIN_HERO_SHARE = 0.8;
const OUT = join(dirname(fileURLToPath(import.meta.url)), "../../data/hero_shape.json");

interface StatRow {
  heroId: number;
  position: string;
  matchCount: number;
  winCount: number;
  networth: number;
  towerDamage: number;
  heroDamage: number;
  disableDuration: number;
  stunDuration: number;
}

async function query(fields: string): Promise<StatRow[]> {
  return ((await stratzStats(fields)).rows ?? []) as StatRow[];
}

function roleOf(position: string): number {
  const n = Number(position.replace("POSITION_", ""));
  return n >= 1 && n <= 5 ? n : 0;
}

function best(rows: StatRow[], heroId: number): StatRow | undefined {
  return rows
    .filter((row) => row.heroId === heroId && row.matchCount >= 100 && roleOf(row.position) > 0)
    .sort((a, b) => b.matchCount - a.matchCount)[0];
}

function at(rows: StatRow[], heroId: number, role: number): StatRow | undefined {
  return rows.find((row) => row.heroId === heroId && roleOf(row.position) === role);
}

const ids = [...new Set(Object.values(heroes).map((hero) => hero.id))].sort((a, b) => a - b);
const idList = ids.join(",");
const select =
  "heroId position matchCount winCount networth towerDamage heroDamage disableDuration stunDuration";

const week = statsWeek(Math.floor(Date.now() / 1000), patchStart());
const from = week === null ? "" : `week: ${week}, `;
console.log(week === null ? "The last full week is from before the patch, so this uses the week so far. It can still hold games from before the patch." : `Using the week from ${new Date(week * 1000).toISOString().slice(0, 10)}.`);

const laneRows = await query(
  `rows: stats(${from}heroIds: [${idList}], bracketBasicIds: [CRUSADER_ARCHON], minTime: 10, maxTime: 10, groupByPosition: true) { ${select} }`
);
const openedRows = await query(
  `rows: stats(${from}heroIds: [${idList}], bracketBasicIds: [CRUSADER_ARCHON], minTime: 15, maxTime: 15, groupByPosition: true) { ${select} }`
);
const lateRows = await query(
  `rows: stats(${from}heroIds: [${idList}], bracketBasicIds: [CRUSADER_ARCHON], minTime: 35, groupByPosition: true) { ${select} }`
);

interface Measured {
  heroId: number;
  role: number;
  lane: number;
  scale: number;
  impact: number;
}

const draft: Array<
  Measured & {
    laneValue: number;
    scaleSample: ScaleSample | null;
    tower: number;
    heroDamage: number;
    disable: number;
    stun: number;
    impactKnown: boolean;
  }
> = [];
const skipped: number[] = [];
for (const heroId of ids) {
  const main = best(laneRows, heroId);
  if (!main) {
    skipped.push(heroId);
    continue;
  }
  const role = roleOf(main.position);
  const opened = at(openedRows, heroId, role);
  const late = at(lateRows, heroId, role);
  const impactRow = late && late.matchCount >= 100 ? late : null;
  const earlyGames = opened && late ? opened.matchCount - late.matchCount : 0;
  const earlyWins = opened && late ? opened.winCount - late.winCount : 0;
  const scaleSample =
    opened &&
    late &&
    late.matchCount >= 100 &&
    earlyGames >= 100 &&
    earlyWins >= 0 &&
    earlyWins <= earlyGames
      ? { earlyWins, earlyGames, lateWins: late.winCount, lateGames: late.matchCount }
      : null;
  if (!scaleSample || !impactRow) skipped.push(heroId);
  draft.push({
    heroId,
    role,
    lane: 0,
    scale: 0,
    impact: 0,
    laneValue: main.networth,
    scaleSample,
    tower: impactRow?.towerDamage ?? 0,
    heroDamage: impactRow?.heroDamage ?? 0,
    disable: impactRow?.disableDuration ?? 0,
    stun: impactRow?.stunDuration ?? 0,
    impactKnown: impactRow != null,
  });
}

const scored = scaleScores(draft.map((row) => row.scaleSample));
for (const [index, row] of draft.entries()) {
  const scale = scored[index];
  if (scale == null) continue;
  row.scale = scale;
}
for (const role of [1, 2, 3, 4, 5]) {
  const group = draft.filter((row) => row.role === role);
  if (group.length === 0) continue;
  const laneValues = group.map((row) => row.laneValue);
  const scoredLane = laneScores(laneValues);
  const impactGroup = group.filter((row) => row.impactKnown);
  const towerValues = impactGroup.map((row) => row.tower);
  const heroValues = impactGroup.map((row) => row.heroDamage);
  const disableValues = impactGroup.map((row) => row.disable);
  const stunValues = impactGroup.map((row) => row.stun);
  group.forEach((row, index) => {
    row.lane = scoredLane[index] ?? 0;
    if (!row.impactKnown) return;
    row.impact = Math.max(
      rankScore(row.tower, towerValues),
      rankScore(row.heroDamage, heroValues),
      rankScore(row.disable, disableValues),
      rankScore(row.stun, stunValues)
    );
  });
}

const heroesOut: Record<string, { lane: number; scale: number; impact: number }> = {};
for (const row of draft) {
  if (row.scaleSample == null || !row.impactKnown) continue;
  heroesOut[String(row.heroId)] = { lane: row.lane, scale: row.scale, impact: row.impact };
}
const roleSamples: RoleSample[] = [];
for (const heroId of ids) {
  for (const role of [1, 2, 3, 4, 5]) {
    const lane = at(laneRows, heroId, role);
    const opened = at(openedRows, heroId, role);
    const late = at(lateRows, heroId, role);
    if (!lane || !late) continue;
    const earlyGames = opened ? opened.matchCount - late.matchCount : 0;
    const earlyWins = opened ? opened.winCount - late.winCount : 0;
    const scaleSample =
      opened &&
      late.matchCount >= 100 &&
      earlyGames >= 100 &&
      earlyWins >= 0 &&
      earlyWins <= earlyGames
        ? { earlyWins, earlyGames, lateWins: late.winCount, lateGames: late.matchCount }
        : null;
    roleSamples.push({
      heroId,
      role,
      networth: lane.networth,
      laneGames: lane.matchCount,
      scale: scaleSample,
      tower: late.towerDamage,
      heroDamage: late.heroDamage,
      disable: late.disableDuration ?? 0,
      stun: late.stunDuration ?? 0,
      lateGames: late.matchCount,
    });
  }
}
const roleGames = await fetchRoleGames(week);
const roles = shapesByRole(roleSamples);
const roleWins: Record<string, Record<string, { wins: number; games: number }>> = {};
for (const [role, heroes] of Object.entries(roles)) {
  const wins: Record<string, { wins: number; games: number }> = {};
  for (const heroId of Object.keys(heroes)) {
    const opened = at(openedRows, Number(heroId), Number(role));
    if (!opened || opened.matchCount < 100) continue;
    wins[heroId] = { wins: opened.winCount, games: opened.matchCount };
  }
  roleWins[role] = wins;
}
const measured = Object.keys(heroesOut).length;
if (measured < ids.length * MIN_HERO_SHARE) {
  throw new Error(`Only ${measured} of ${ids.length} heroes came back. Nothing written.`);
}

// Rename keeps an interrupted run from leaving a half-written file.
function save(path: string, value: unknown, indent?: number): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, indent));
  renameSync(tmp, path);
}

mkdirSync(dirname(OUT), { recursive: true });
save(
  OUT,
    {
      _meta: {
        source: "stratz",
        bracket: "CRUSADER_ARCHON",
        generatedAt: new Date().toISOString(),
        week: week === null ? null : new Date(week * 1000).toISOString(),
      },
      heroes: heroesOut,
      roles,
      roleWins,
      roleGames,
  },
  2
);
console.log(`shape: ${Object.keys(heroesOut).length} heroes`);
if (skipped.length > 0) console.log(`skipped: ${skipped.join(",")}`);

// The role stats are saved, so the app gets them even if the lanes fail below.
await reloadRunningApp();

console.log("Fetching lane results and builds…");
const { lanes, own, high } = await fetchLanes(ids, week);
const table = laneTable(lanes);
const covered = Object.keys(table[3]?.heroes ?? {}).length;
if (covered < ids.length / 2) throw new Error(`Only ${covered} offlaners came back. Lanes not written.`);

function buildsFrom(counts: BuildCounts, source: "ranked" | "high") {
  return Object.fromEntries(
    Object.entries(counts.builds).flatMap(([key, row]) => {
      const role = Number(key.split("-")[1]);
      const start = startingItems(counts.starts[key] ?? [], row.games, role, ITEM_BY_ID);
      const build = rankedBuild(row, start, ITEM_BY_ID, ITEMS, isSkill, source);
      return build ? [[key, build] as const] : [];
    })
  );
}
const ranked = buildsFrom(own, "ranked");
const highBuilds = buildsFrom(high, "high");
save(join(dirname(OUT), "lanes.json"), {
  generatedAt: new Date().toISOString(),
  table,
  builds: ranked,
  highBuilds,
});
console.log(`lanes: ${lanes.length} hero pairs, ${Object.keys(ranked).length} builds at your rank, ${Object.keys(highBuilds).length} from Divine and Immortal`);
await reloadRunningApp();

// Builds the draft tables and the build advice, and writes them to backend/data/.
// Run every few days and after each Dota patch. Takes up to ten minutes, no key.
//
//   npm run fetch-data
//   npm run fetch-data -- --builds  (only the item and skill builds, a few seconds)
//   npm run fetch-data -- --answers (only what to buy into each enemy, a few minutes)
//   npm run fetch-data -- --force   (write even a small or shrunken dataset)

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ITEMS, isSkill } from "../data/coach.js";
import { refuseDrafts } from "../data/guard.js";
import { DATA_DIR } from "../data/loader.js";
import { fetchDraftTables, fetchLeagueGames, fetchYear } from "../data/opendota.js";
import { buildAnswers } from "../engine/answers.js";
import { PARTS_ONLY, buildCoach } from "../engine/coach.js";
import { reloadRunningApp } from "./reload.js";
import "dotenv/config";

const MIN_LEAGUE_GAMES = 500;
const MIN_YEAR_LANES = 30_000;
const ANSWER_DAYS = 14;

async function main(): Promise<void> {
  mkdirSync(DATA_DIR, { recursive: true });
  const only = ["--builds", "--answers"].filter((flag) => process.argv.includes(flag));
  const wants = (flag: string) => only.length === 0 || only.includes(flag);
  // Any one may be saved without the others, and the app should get what there is.
  let saved = false;
  try {
    if (only.length === 0) saved = await writeDrafts();
    if (wants("--builds")) saved = (await writeBuilds()) || saved;
    // A year of games barely moves in a week, so this one is not redone every time.
    if (only.includes("--answers") || (wants("--answers") && answersAge() >= ANSWER_DAYS)) {
      saved = (await writeAnswers()) || saved;
    }
  } finally {
    if (saved) await reloadRunningApp();
  }
}

async function writeDrafts(): Promise<boolean> {
  console.log("Fetching ranked drafts, Crusader to Immortal, from OpenDota…");
  const { matchups, allies, meta, games } = await fetchDraftTables();
  const refusal = refuseDrafts({ heroes: Object.keys(meta).length, games }, savedHeroes());
  if (refusal && !process.argv.includes("--force")) {
    console.error(`     Kept the old matchups: ${refusal}`);
    process.exitCode = 1;
    return false;
  }
  writeJson("matchups.json", matchups);
  writeJson("allies.json", allies);
  writeJson("hero_stats.json", {
    ...meta,
    _meta: {
      generatedAt: new Date().toISOString(),
      source: "opendota",
      bracket: "CRUSADER_TO_IMMORTAL",
      games,
    },
  });
  console.log(`     saved matchups and ally pairs from ${games} drafts`);
  return true;
}

async function writeBuilds(): Promise<boolean> {
  console.log("Fetching league builds…");
  const coach = buildCoach(await fetchLeagueGames(), ITEMS, isSkill);
  if (coach.games < MIN_LEAGUE_GAMES) {
    console.error(`     Kept the old builds: only ${coach.games} league lanes came back.`);
    process.exitCode = 1;
    return false;
  }
  writeJson("coach.json", { generatedAt: new Date().toISOString(), ...coach });
  console.log(`     saved ${Object.keys(coach.builds).length} builds`);
  return true;
}

async function writeAnswers(): Promise<boolean> {
  console.log("Fetching a year of league lanes, for what to buy into each enemy…");
  const finished = Object.keys(ITEMS).filter((key) => ITEMS[key].finished);
  const answers = buildAnswers(await fetchYear(finished), PARTS_ONLY);
  if (answers.games < MIN_YEAR_LANES) {
    console.error(`     Kept the old answers: only ${answers.games} lanes came back.`);
    process.exitCode = 1;
    return false;
  }
  writeJson("answers.json", { generatedAt: new Date().toISOString(), ...answers });
  console.log(`     saved verdicts on ${Object.keys(answers.versus).length} enemies`);
  return true;
}

function answersAge(): number {
  try {
    const saved = JSON.parse(readFileSync(join(DATA_DIR, "answers.json"), "utf-8")) as { generatedAt: string };
    return (Date.now() - Date.parse(saved.generatedAt)) / 86_400_000;
  } catch {
    return Infinity;
  }
}

// Missing or unreadable counts as zero, so a first run is never blocked.
function savedHeroes(): number {
  try {
    const saved = JSON.parse(readFileSync(join(DATA_DIR, "hero_stats.json"), "utf-8")) as object;
    return Object.keys(saved).filter((key) => /^\d+$/.test(key)).length;
  } catch {
    return 0;
  }
}

// Rename keeps an interrupted run from leaving a half-written file.
function writeJson(file: string, value: unknown): void {
  const path = join(DATA_DIR, file);
  writeFileSync(`${path}.tmp`, JSON.stringify(value));
  renameSync(`${path}.tmp`, path);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

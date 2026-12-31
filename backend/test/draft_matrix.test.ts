import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { activeShape, roleGames, roleShape } from "../src/data/hero_shape.js";
import { getAllies, getCoach, getHeroes, getLanes, getHeroMeta, getMatchups } from "../src/data/loader.js";
import { NO_FIT } from "../src/engine/role_fit.js";
import { recommend } from "../src/engine/recommendation.js";
import type { DraftState } from "../src/types.js";

const overallShape = activeShape();
function heroesShape(heroId: number) {
  return overallShape[heroId] ?? null;
}

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "../data");
const ready =
  existsSync(join(dataDir, "hero_shape.json")) &&
  existsSync(join(dataDir, "matchups.json")) &&
  existsSync(join(dataDir, "allies.json"));

const factors = {
  lane: true,
  scale: true,
  impact: true,
  counter: true,
  synergy: true,
  winRate: true,
};

function draft(role: number, enemies: number[]): DraftState {
  return {
    allyPicks: [],
    enemyPicks: enemies,
    bans: [],
    yourRole: role,
    round: 1,
    yourSide: "radiant",
    poolOnly: false,
    factors,
  };
}

describe.skipIf(!ready)("drafts against every position and every hero", () => {
  const heroes = getHeroes();
  const matchups = getMatchups();
  const meta = getHeroMeta();
  const allies = getAllies();
  const rolePrior = roleGames();
  const lanes = getLanes()?.table;
  const buys = getCoach()?.coreBuys;
  const proRecords = getCoach()?.records;
  const highWins = getLanes()?.highBuilds;

  it("scores every available hero for every role against every enemy", () => {
    const holes: string[] = [];
    for (const role of [0, 1, 2, 3, 4, 5]) {
      for (const enemy of heroes) {
        const recs = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), allies, rolePrior, lanes, buys, proRecords, highWins },
          0
        );
        const expected = heroes.filter((hero) => hero.id !== enemy.id);
        if (recs.length !== expected.length) {
          holes.push(`role ${role} vs ${enemy.id}: ${recs.length} of ${expected.length}`);
        }
        for (const rec of recs) {
          const score = rec.breakdown;
          if (role >= 1 && role <= 5 && rec.suggestedPosition !== role) {
            holes.push(`role ${role} vs ${enemy.id} hero ${rec.heroId} suggested ${rec.suggestedPosition}`);
          }
          if (role >= 1 && role <= 5) {
            const measured = roleShape(rec.heroId, role) ?? heroesShape(rec.heroId);
            const lane = measured?.lane ?? 0;
            const scale = measured?.scale ?? 0;
            const impact = measured?.impact ?? 0;
            if (
              score.laneScore !== lane ||
              score.scaleScore !== scale ||
              score.impactScore !== impact
            ) {
              holes.push(
                `role ${role} vs ${enemy.id} hero ${rec.heroId} used ${score.laneScore}/${score.scaleScore}/${score.impactScore} not ${lane}/${scale}/${impact}`
              );
            }
          }
          if (
            score.laneScore == null ||
            score.scaleScore == null ||
            score.impactScore == null ||
            Object.values(rec.points).some((value) => !Number.isFinite(value)) ||
            !Number.isFinite(rec.totalScore)
          ) {
            holes.push(`role ${role} vs ${enemy.id} hero ${rec.heroId}`);
          }
        }
      }
    }
    expect(holes).toEqual([]);
  }, 180000);

  it("scores All by each hero's own roles", () => {
    const recs = recommend(
      { heroes, matchups, meta, profile: null, draft: draft(0, [70]), allies, rolePrior, lanes, buys, proRecords, highWins },
      0
    );
    for (const rec of recs) {
      const best = Math.max(...rec.roleScores!.map((row) => row.totalScore));
      expect(rec.totalScore).toBe(best);
      expect(rec.roleScores!.find((row) => row.role === rec.suggestedPosition)?.totalScore).toBe(best);
    }
  });

  it("never leads with a hero nobody plays in the role", () => {
    const misses: string[] = [];
    for (const role of [1, 2, 3, 4, 5]) {
      for (const enemy of heroes) {
        const [top] = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), allies, rolePrior, lanes, buys, proRecords, highWins },
          1
        );
        if (!roleShape(top.heroId, role) || top.points.fit <= NO_FIT) misses.push(`role ${role} vs ${enemy.id}: ${top.heroId}`);
      }
    }
    expect(misses).toEqual([]);
  }, 180000);

  it("never puts a support or a pure carry near the top of the offlane", () => {
    const wrong = new Set(
      ["Rubick", "Silencer", "Juggernaut", "Sniper", "Weaver", "Crystal Maiden", "Lion"].map(
        (name) => heroes.find((hero) => hero.localizedName === name)!.id
      )
    );
    const misses: string[] = [];
    for (const enemy of heroes) {
      const top = recommend(
        { heroes, matchups, meta, profile: null, draft: draft(3, [enemy.id]), allies, rolePrior, lanes, buys, proRecords, highWins },
        20
      );
      for (const rec of top) if (wrong.has(rec.heroId)) misses.push(`${rec.heroId} vs ${enemy.id}`);
    }
    expect(misses).toEqual([]);
  }, 60000);
});

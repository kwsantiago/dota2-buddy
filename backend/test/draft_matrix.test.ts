import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MATCHUP_SAMPLE_FLOOR, roleShape } from "../src/data/hero_shape.js";
import { itemUpgrades, loadItemSample } from "../src/data/item_sample.js";
import { getCarryPrior, getHeroes, getHeroMeta, getMatchups } from "../src/data/loader.js";
import { coreBuild } from "../src/engine/items.js";
import { recommend } from "../src/engine/recommendation.js";
import type { DraftState } from "../src/types.js";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "../data");
const ready =
  existsSync(join(dataDir, "hero_shape.json")) &&
  existsSync(join(dataDir, "matchups.json")) &&
  existsSync(join(dataDir, "items"));

const factors = {
  lane: true,
  scale: true,
  impact: true,
  counter: true,
  synergy: true,
  meta: false,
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
  const carryPrior = getCarryPrior();

  it("scores every available hero for every role against every enemy", () => {
    const holes: string[] = [];
    for (const role of [0, 1, 2, 3, 4, 5]) {
      for (const enemy of heroes) {
        const recs = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), carryPrior },
          0
        );
        const expected = heroes.filter(
          (hero) =>
            hero.id !== enemy.id &&
            (role === 0 ||
              hero.positions.includes(role) ||
              roleShape(hero.id, role) != null)
        );
        if (recs.length !== expected.length) {
          holes.push(`role ${role} vs ${enemy.id}: ${recs.length} of ${expected.length}`);
        }
        for (const rec of recs) {
          const score = rec.breakdown;
          if (role >= 1 && role <= 5 && rec.suggestedPosition !== role) {
            holes.push(`role ${role} vs ${enemy.id} hero ${rec.heroId} suggested ${rec.suggestedPosition}`);
          }
          if (role >= 1 && role <= 5) {
            const measured = roleShape(rec.heroId, role);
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
            !Number.isFinite(score.counterScore) ||
            !Number.isFinite(score.synergyScore) ||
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
      { heroes, matchups, meta, profile: null, draft: draft(0, []), carryPrior },
      0
    );
    const visage = recs.find((rec) => rec.heroId === 92);
    const huskar = recs.find((rec) => rec.heroId === 59);
    expect(visage?.roleScores?.some((row) => row.role === 2)).toBe(true);
    expect(visage?.roleScores?.some((row) => row.role === 3)).toBe(true);
    const mid = visage?.roleScores?.find((row) => row.role === 2);
    const off = visage?.roleScores?.find((row) => row.role === 3);
    expect(mid?.totalScore).toBeGreaterThan(off?.totalScore ?? 0);
    expect(visage?.totalScore).toBe(mid?.totalScore);
    expect(visage?.winRate).toBe(mid?.winRate);
    expect(mid?.winRate).toBeGreaterThan(0.62);
    expect(visage?.suggestedPosition).toBe(2);
    expect(huskar?.totalScore).not.toBe(0);
    expect(huskar?.roleScores?.some((row) => row.role === 3)).toBe(true);
    const vsUrsa = recommend(
      { heroes, matchups, meta, profile: null, draft: draft(0, [70]), carryPrior },
      0
    );
    const wk = vsUrsa.find((rec) => rec.heroId === 42);
    expect(wk?.roleScores?.every((row) => row.totalScore <= (wk.totalScore ?? 0))).toBe(true);
    expect(wk?.suggestedPosition).toBe(2);
  });

  it("keeps Smash offlaners that the role tags miss", () => {
    const recs = recommend(
      { heroes, matchups, meta, profile: null, draft: draft(3, []), carryPrior },
      0
    );
    for (const id of [102, 57, 20, 135, 1]) {
      expect(recs.some((rec) => rec.heroId === id)).toBe(true);
    }
    expect(heroes.find((hero) => hero.id === 1)?.positions).toEqual([1]);
  });

  it("picks a hero who clears lane, scale, and impact", () => {
    const misses: string[] = [];
    for (const role of [0, 1, 2, 3, 4, 5]) {
      for (const enemy of heroes) {
        const recs = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), carryPrior },
          0
        );
        const hasClearer = recs.some((rec) => {
          const score = rec.breakdown;
          const clears =
            (score.laneScore ?? 0) >= 50 &&
            (score.scaleScore ?? 0) >= 50 &&
            (score.impactScore ?? 0) >= 50;
          const row = matchups[rec.heroId]?.[enemy.id];
          return clears && row != null && row.gamesPlayed >= MATCHUP_SAMPLE_FLOOR;
        });
        if (!hasClearer) continue;
        const pick = recs[0];
        const pickedScore = pick?.breakdown;
        const pickedClears =
          (pickedScore?.laneScore ?? 0) >= 50 &&
          (pickedScore?.scaleScore ?? 0) >= 50 &&
          (pickedScore?.impactScore ?? 0) >= 50;
        if (!pickedClears) {
          const picked = heroes.find((hero) => hero.id === pick?.heroId);
          misses.push(`role ${role} vs ${enemy.localizedName}: ${picked?.localizedName ?? "none"} missed a check`);
        }
      }
    }
    expect(misses).toEqual([]);
  }, 180000);

  it("uses the hidden carry on offlane and soft support until a carry is picked", () => {
    const priorTotal = Object.values(carryPrior).reduce((sum, games) => sum + games, 0);
    expect(priorTotal).toBeGreaterThan(0);
    const likelyCarry = (hero: (typeof heroes)[number]) =>
      hero.positions[0] === 1 || (carryPrior[hero.id] ?? 0) / priorTotal >= 0.01;
    const holes: string[] = [];
    let hiddenChanged = 0;
    for (const role of [3, 4]) {
      for (const enemy of heroes) {
        const withPrior = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), carryPrior },
          0
        );
        const without = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]) },
          0
        );
        if (withPrior.length !== without.length) {
          holes.push(`role ${role} vs ${enemy.id}: ${withPrior.length} of ${without.length}`);
        }
        for (const rec of withPrior) {
          if (!Number.isFinite(rec.totalScore) || (rec.winRate != null && !Number.isFinite(rec.winRate))) {
            holes.push(`role ${role} vs ${enemy.id} hero ${rec.heroId} missing a matchup`);
          }
        }
        const same = withPrior.every((rec, i) => rec.heroId === without[i]?.heroId && rec.totalScore === without[i]?.totalScore);
        if (likelyCarry(enemy)) {
          if (!same) holes.push(`role ${role} vs ${enemy.localizedName} changed after the carry was picked`);
        } else if (!same) {
          hiddenChanged += 1;
        }
      }
    }
    expect(holes).toEqual([]);
    expect(hiddenChanged).toBeGreaterThan(0);
  }, 180000);

  it("has a three item build for every hero in every position they play", () => {
    const upgrades = itemUpgrades();
    const holes: string[] = [];
    for (const hero of heroes) {
      for (const role of hero.positions) {
        const loaded = loadItemSample(hero.id, role);
        const build = loaded ? coreBuild(loaded.sample, upgrades) : null;
        if (!build || build.items.length < 3) {
          holes.push(`${hero.localizedName} ${role} ${build?.items.length ?? 0}`);
        }
      }
    }
    expect(holes).toEqual([]);
  });
});

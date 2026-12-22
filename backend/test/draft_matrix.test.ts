import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MATCHUP_SAMPLE_FLOOR, activeShape, roleShape } from "../src/data/hero_shape.js";
import { itemUpgrades, loadItemSample } from "../src/data/item_sample.js";
import { getCarryGames, getCarryPrior, getHeroes, getHeroMeta, getMatchups } from "../src/data/loader.js";
import { coreBuild } from "../src/engine/items.js";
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
  const carryGames = getCarryGames();

  it("scores every available hero for every role against every enemy", () => {
    const holes: string[] = [];
    for (const role of [0, 1, 2, 3, 4, 5]) {
      for (const enemy of heroes) {
        const recs = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), carryPrior, carryGames },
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
      { heroes, matchups, meta, profile: null, draft: draft(0, []), carryPrior, carryGames },
      0
    );
    const visage = recs.find((rec) => rec.heroId === 92);
    const huskar = recs.find((rec) => rec.heroId === 59);
    expect(visage?.roleScores?.some((row) => row.role === 2)).toBe(true);
    expect(visage?.roleScores?.some((row) => row.role === 3)).toBe(true);
    const mid = visage?.roleScores?.find((row) => row.role === 2);
    const off = visage?.roleScores?.find((row) => row.role === 3);
    expect(off?.totalScore).toBeGreaterThan(mid?.totalScore ?? 0);
    expect(visage?.totalScore).toBe(off?.totalScore);
    expect(visage?.winRate).toBe(off?.winRate);
    expect(mid?.winRate).toBeGreaterThan(0.5);
    expect(visage?.suggestedPosition).toBe(3);
    expect(huskar?.totalScore).not.toBe(0);
    expect(huskar?.roleScores?.some((row) => row.role === 3)).toBe(true);
    const vsUrsa = recommend(
      { heroes, matchups, meta, profile: null, draft: draft(0, [70]), carryPrior, carryGames },
      0
    );
    const wk = vsUrsa.find((rec) => rec.heroId === 42);
    expect(wk?.roleScores?.every((row) => row.totalScore <= (wk.totalScore ?? 0))).toBe(true);
    expect(wk?.suggestedPosition).toBe(
      wk?.roleScores?.slice().sort((a, b) => b.totalScore - a.totalScore)[0]?.role
    );
  });

  it("keeps Smash offlaners that the role tags miss", () => {
    const recs = recommend(
      { heroes, matchups, meta, profile: null, draft: draft(3, []), carryPrior, carryGames },
      0
    );
    for (const id of [102, 57, 20, 135, 103]) {
      expect(recs.some((rec) => rec.heroId === id)).toBe(true);
    }
    expect(heroes.find((hero) => hero.id === 1)?.positions).toEqual([1]);
    expect(recs.some((rec) => rec.heroId === 1)).toBe(true);
    expect(recs.some((rec) => rec.heroId === 80)).toBe(true);
    expect(recs.some((rec) => rec.heroId === 107)).toBe(true);
    expect(recs.find((rec) => rec.heroId === 1)?.totalScore).toBeLessThan(50);
    expect(recs.find((rec) => rec.heroId === 80)?.totalScore).toBeLessThan(50);
    expect(recs.find((rec) => rec.heroId === 107)?.totalScore).toBeLessThan(50);
    expect(roleShape(recs[0].heroId, 3)).not.toBeNull();
  });

  it("picks a hero who clears lane, scale, and impact", () => {
    const misses: string[] = [];
    for (const role of [0, 1, 2, 3, 4, 5]) {
      for (const enemy of heroes) {
        const recs = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), carryPrior, carryGames },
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
    const likelyCarry = (hero: (typeof heroes)[number]) => {
      const played = carryGames[hero.id] ?? 0;
      if (played > 0) return (carryPrior[hero.id] ?? 0) / played >= 0.5;
      return hero.positions[0] === 1;
    };
    const holes: string[] = [];
    let hiddenChanged = 0;
    for (const role of [3, 4]) {
      for (const enemy of heroes) {
        const withPrior = recommend(
          { heroes, matchups, meta, profile: null, draft: draft(role, [enemy.id]), carryPrior, carryGames },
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

    const wk = heroes.find((hero) => hero.id === 42)!;
    const sniper = heroes.find((hero) => hero.id === 35)!;
    const pa = heroes.find((hero) => hero.id === 44)!;
    expect(likelyCarry(wk)).toBe(false);
    expect(likelyCarry(sniper)).toBe(false);
    expect(likelyCarry(pa)).toBe(true);
    for (const enemy of [wk, sniper]) {
      const withPrior = recommend(
        { heroes, matchups, meta, profile: null, draft: draft(3, [enemy.id, 26]), carryPrior, carryGames },
        0
      );
      const without = recommend(
        { heroes, matchups, meta, profile: null, draft: draft(3, [enemy.id, 26]) },
        0
      );
      const same = withPrior.every((rec, i) => rec.heroId === without[i]?.heroId && rec.totalScore === without[i]?.totalScore);
      expect(same).toBe(false);
    }
    const paWith = recommend(
      { heroes, matchups, meta, profile: null, draft: draft(3, [pa.id, 26]), carryPrior, carryGames },
      0
    );
    const paWithout = recommend(
      { heroes, matchups, meta, profile: null, draft: draft(3, [pa.id, 26]) },
      0
    );
    expect(paWith.map((rec) => rec.heroId)).toEqual(paWithout.map((rec) => rec.heroId));
  }, 180000);

  it("has a three item build for every hero in every position they play", () => {
    const upgrades = itemUpgrades();
    const holes: string[] = [];
    for (const hero of heroes) {
      const roles = new Set(hero.positions);
      for (const role of [1, 2, 3, 4, 5]) {
        if (roleShape(hero.id, role)) roles.add(role);
      }
      for (const role of roles) {
        const loaded = loadItemSample(hero.id, role);
        const build = loaded ? coreBuild(loaded.sample, upgrades) : null;
        const note = loaded?.positionNote ?? "";
        if (!build || build.items.length < 3 || note.includes("Legend and Ancient")) {
          holes.push(`${hero.localizedName} ${role} ${build?.items.length ?? 0}`);
        }
      }
    }
    expect(holes).toEqual([]);
  });
});

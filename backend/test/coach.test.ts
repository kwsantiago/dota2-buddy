import { describe, expect, it } from "vitest";
import { answersFor, buildCoach, type ItemInfo, type LeagueGame } from "../src/engine/coach.js";
import { ITEMS, isSkill } from "../src/data/coach.js";
import { OWN_BUILDS } from "../src/data/own_builds.js";
import { draftTables } from "../src/data/opendota.js";

const item = (cost: number, finished = false, parts: string[] = []): ItemInfo => ({
  id: 0,
  label: "x",
  cost,
  finished,
  parts,
});
const items = {
  tango: item(90),
  branches: item(55),
  boots: item(500),
  yasha: item(2100, true),
  manta: item(4550, true, ["yasha"]),
  mkb: item(5000, true),
};
const game = (over: Partial<LeagueGame> = {}): LeagueGame => ({
  hero: 1,
  role: 1,
  current: true,
  won: true,
  buys: [["tango", -80], ["branches", -80], ["branches", -80], ["yasha", 900], ["manta", 1300]],
  skills: [10, 11, 10, 11, 10, 12, 10, 11, 11, 13],
  enemies: [[9, 3]],
  ...over,
});
const many = (n: number, over: Partial<LeagueGame> = {}) => Array.from({ length: n }, () => game(over));
const build = (games: LeagueGame[]) => buildCoach(games, items, () => true);

describe("builds", () => {
  it("keeps both branches, drops an upgraded part, and copies the skill order", () => {
    const row = build(many(20)).builds["1-1"];
    expect(row.start).toEqual(["branches", "branches", "tango"]);
    expect(row.core.map((c) => c.key)).toEqual(["manta"]);
    expect(row.skills).toEqual(game().skills);
    expect(row.source).toBe("patch");
  });

  it("shows a stat start with the Tango bought at the runes", () => {
    const later: LeagueGame["buys"] = [["branches", -80], ["branches", -80], ["tango", 20], ["yasha", 900]];
    const row = build([...many(14, { buys: later }), ...many(6)]).builds["1-1"];
    expect(row.start).toEqual(["branches", "branches"]);
    expect(row.afterRunes).toEqual(["tango"]);
    expect(build(many(20)).builds["1-1"].afterRunes).toEqual([]);
  });

  it("does not spend the gold on free wards", () => {
    const buys: LeagueGame["buys"] = [["ward_dispenser", -80], ["ward_dispenser", -80], ["tango", -80]];
    const row = buildCoach(many(20, { buys }), { ...items, ward_dispenser: item(50) }, () => true);
    expect(row.builds["1-1"].start).toEqual(["tango"]);
  });

  it("keeps the written guide's answers with no fetched data", () => {
    expect(answersFor(null, 1, [7], { mkb: [7] }).map((row) => row.key)).toEqual(["mkb"]);
  });

  it("fills the gold with the next most common item", () => {
    const buys: LeagueGame["buys"] = [["branches", -80], ["tango", -80]];
    const row = buildCoach(
      [...many(15, { buys }), ...many(5, { buys: [...buys, ["ring", -80]] })],
      { ...items, ring: item(175) },
      () => true
    ).builds["1-1"];
    expect(row.start).toEqual(["branches", "ring", "tango"]);
  });

  it("starts Quelling Blade on the offlane only when most pros do", () => {
    const quelling = { ...items, quelling_blade: item(100) };
    const start = (role: number, taken: number) =>
      buildCoach(
        [
          ...many(taken, { role, buys: [["quelling_blade", -80]] }),
          ...many(20 - taken, { role, buys: [["branches", -80]] }),
        ],
        quelling,
        () => true
      ).builds[`1-${role}`].start;
    expect(start(3, 9)).not.toContain("quelling_blade");
    expect(start(3, 12)).toContain("quelling_blade");
    expect(start(1, 9)).toContain("quelling_blade");
  });

  it("never lists a part as a goal, and counts wins on this patch only", () => {
    const coach = build([...many(12), ...many(8, { won: false }), ...many(5, { current: false })]);
    expect(coach.records["1-1"]).toEqual({ games: 20, wins: 12 });
    expect(build(many(20, { buys: [["yasha", 900], ["mkb", 1300]] })).builds["1-1"].core.map((c) => c.key)).toEqual(["mkb"]);
  });

  it("falls back to older games and says so", () => {
    expect(build(many(20, { current: false })).builds["1-1"].source).toBe("older");
    expect(build(many(3)).builds["1-1"]).toBeUndefined();
  });

  it("starts within 600 gold in every written guide, with real items and skills", () => {
    for (const own of Object.values(OWN_BUILDS)) {
      expect(own.start.reduce((sum, key) => sum + ITEMS[key].cost, 0)).toBeLessThanOrEqual(600);
      for (const row of own.core) expect(ITEMS[row.key]).toBeDefined();
      for (const id of own.skills) expect(isSkill(id)).toBe(true);
    }
  });
});

describe("supports and small samples", () => {
  it("builds position 5 without mixing it into the core habits", () => {
    const coach = build([
      ...many(20, { buys: [["manta", 1200]] }),
      ...many(20, { role: 5, buys: [["mkb", 1200]] }),
    ]);
    expect(coach.builds["1-5"].core.map((c) => c.key)).toEqual(["mkb"]);
    expect(coach.coreBuys[1]).toEqual({ manta: 1 });
  });

  it("does not read a habit from one game", () => {
    expect(build([game({ hero: 7 })]).coreBuys[7]).toBeUndefined();
  });
});

describe("answers to an enemy", () => {
  const withMkb: LeagueGame["buys"] = [["mkb", 1500]];
  const coach = build([
    ...many(40, { enemies: [[7, 1]], buys: withMkb }),
    ...many(160, { enemies: [[8, 1]] }),
  ]);

  it("finds the item bought far more often into that enemy", () => {
    const [answer] = answersFor(coach, 1, [7, 8]);
    expect(answer.key).toBe("mkb");
    expect(answer.against).toEqual([{ heroId: 7, more: 5 }]);
  });

  it("adds the written guide's answer without repeating it", () => {
    const rows = answersFor(coach, 1, [7, 8], { mkb: [7], manta: [8] });
    expect(rows.filter((row) => row.key === "mkb")).toHaveLength(1);
    expect(rows.find((row) => row.key === "manta")?.against).toContainEqual({ heroId: 8 });
    expect(rows.find((row) => row.key === "mkb")?.against).toEqual([{ heroId: 7 }]);
  });

  it("never suggests an item the hero does not buy", () => {
    expect(answersFor(coach, 2, [7])).toEqual([]);
  });

  it("is not fooled by an enemy who only meets the usual buyers", () => {
    const usual = build([
      ...many(60, { hero: 1, buys: withMkb, enemies: [[7, 1]] }),
      ...many(60, { hero: 2, enemies: [[8, 1]] }),
    ]);
    expect(answersFor(usual, 1, [7])).toEqual([]);
  });
});

describe("draft tables", () => {
  it("reads both sides of a matchup and one shared result for allies", () => {
    const { matchups, allies, games } = draftTables([[1, 2, 100, 60]], [[1, 3, 100, 55]]);
    expect(matchups[1][2].winRate).toBeCloseTo(0.6);
    expect(matchups[2][1].winRate).toBeCloseTo(0.4);
    expect(allies[1][3]).toEqual(allies[3][1]);
    expect(games).toBe(4);
  });

  it("drops rows that are not plain counts", () => {
    const bad = [["__proto__", "x", 1, 1], [1, 2, 10, 11], [1, 1, 5, 2]] as unknown as Array<
      [number, number, number, number]
    >;
    expect(draftTables(bad, bad).matchups).toEqual({});
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

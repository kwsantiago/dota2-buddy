import { describe, expect, it } from "vitest";
import { answersFor, buildAnswers, startersFor, type EnemyVerdict, type LaneGame } from "../src/engine/answers.js";
import { getAnswers, getHeroes } from "../src/data/loader.js";
import { ITEMS } from "../src/data/coach.js";

const lane = (over: Partial<LaneGame> = {}): LaneGame => ({
  hero: 1,
  role: 1,
  era: 1,
  items: [],
  start: [],
  enemies: [[8, 3]],
  ...over,
});
const many = (n: number, over: Partial<LaneGame> = {}) => Array.from({ length: n }, () => lane(over));
const build = (games: LaneGame[]) => buildAnswers(games, new Set(["yasha"]));

describe("verdicts", () => {
  it("finds an item bought more into an enemy, with both rates", () => {
    const { versus } = build([
      ...many(100, { enemies: [[7, 3]], items: ["mkb"] }),
      ...many(100, { enemies: [[7, 3]] }),
      ...many(20, { items: ["mkb"] }),
      ...many(780),
    ]);
    expect(versus[7].changes).toEqual([{ key: "mkb", rate: 0.5, usual: 0.12 }]);
    expect(versus[8]).toEqual({ games: 800, changes: [] });
  });

  it("does not credit an enemy with what its usual opponents buy anyway", () => {
    const { versus } = build([
      ...many(300, { hero: 1, items: ["mkb"], enemies: [[7, 3]] }),
      ...many(300, { hero: 2, enemies: [[8, 3]] }),
    ]);
    expect(versus[7].changes).toEqual([]);
  });

  it("does not mistake a new patch for an answer", () => {
    const { versus } = build([
      ...many(300, { era: 2, items: ["mkb"], enemies: [[7, 3]] }),
      ...many(300, { era: 1 }),
    ]);
    expect(versus[7].changes).toEqual([]);
  });

  it("leaves out parts, luck, and small samples", () => {
    const { versus } = build([
      ...many(60, { enemies: [[7, 3]], items: ["yasha"] }),
      ...many(10, { enemies: [[7, 3]], items: ["mkb"] }),
      ...many(500),
    ]);
    expect(versus[7].changes).toEqual([]);
  });

  it("reads starting items only from the lane you share", () => {
    const { lane: found } = build([
      ...many(150, { enemies: [[7, 3], [9, 2]], start: ["magic_stick"] }),
      ...many(600, { enemies: [[8, 3], [9, 2]] }),
    ]);
    expect(found["7-1"].changes.map((row) => row.key)).toEqual(["magic_stick"]);
    expect(found["9-1"]).toBeUndefined();
  });
});

describe("advice for a hero", () => {
  const verdicts: Record<number, EnemyVerdict> = {
    7: { games: 900, changes: [{ key: "mkb", rate: 0.4, usual: 0.1 }, { key: "bkb", rate: 0.6, usual: 0.5 }] },
    8: { games: 500, changes: [] },
  };
  const ask = (enemies: number[], habit: string[], own = {}) =>
    answersFor((enemy) => verdicts[enemy], enemies, new Set(habit), own);

  it("puts the biggest change first and only names items the hero buys", () => {
    expect(ask([7], ["mkb", "bkb"]).answers.map((row) => row.key)).toEqual(["mkb", "bkb"]);
    expect(ask([7], ["bkb"]).answers.map((row) => row.key)).toEqual(["bkb"]);
  });

  it("never leaves an enemy without a verdict", () => {
    const { quiet } = ask([7, 8, 99], ["heart"]);
    expect(quiet).toEqual([
      { heroId: 7, games: 900, enough: true },
      { heroId: 8, games: 500, enough: true },
      { heroId: 99, games: 0, enough: false },
    ]);
  });

  it("adds the written guide, and keeps it with no fetched data", () => {
    expect(ask([8], [], { manta: [8] })).toEqual({
      answers: [{ key: "manta", against: [{ heroId: 8 }] }],
      quiet: [],
    });
    expect(ask([7], [], { mkb: [7] }).answers[0].against).toEqual([
      { heroId: 7, rate: 0.4, usual: 0.1 },
    ]);
  });
});

describe("starting items worth suggesting", () => {
  it("never offers Quelling Blade on the offlane, and does elsewhere", () => {
    const verdict = { games: 900, changes: [{ key: "quelling_blade", rate: 0.4, usual: 0.29 }] };
    const at = (role: number) => answersFor(() => verdict, [26], startersFor(role)).answers;
    expect(at(3)).toEqual([]);
    expect(at(1).map((row) => row.key)).toEqual(["quelling_blade"]);
    expect(startersFor(3).has("magic_stick")).toBe(true);
  });
});

const real = getAnswers();

describe.skipIf(!real)("answers.json", () => {
  const byName = (name: string) => getHeroes().find((hero) => hero.localizedName === name)!.id;
  const keys = (name: string) => real!.versus[byName(name)].changes.map((row) => row.key);

  it("has a verdict on every enemy, from hundreds of lanes unless it is new", () => {
    const thin = getHeroes()
      .filter((hero) => (real!.versus[hero.id]?.games ?? 0) < 300)
      .map((hero) => hero.localizedName);
    expect(thin.filter((name) => name !== "Bex & Bogg")).toEqual([]);
  });

  it("finds the answers the game is known for", () => {
    expect(keys("Phantom Assassin")).toContain("monkey_king_bar");
    expect(keys("Bristleback")).toContain("silver_edge");
    expect(keys("Phantom Lancer")).toContain("mjollnir");
    expect(keys("Muerta")).toContain("black_king_bar");
    expect(keys("Muerta")).not.toContain("nullifier");
  });

  it("only names real items, bought more than usual", () => {
    for (const { changes } of Object.values(real!.versus)) {
      for (const row of changes) {
        expect(ITEMS[row.key]).toBeDefined();
        expect(row.rate).toBeGreaterThan(row.usual);
      }
    }
  });
});

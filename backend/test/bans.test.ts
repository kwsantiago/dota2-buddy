import { describe, expect, it } from "vitest";
import { suggestBans } from "../src/engine/bans.js";
import { hero, matchup, meta } from "./fixtures.js";

const GOOD = 1, WEAK = 2, COMMON = 3, RARE = 4, HARMLESS = 5;
const heroes = [GOOD, WEAK, COMMON, RARE, HARMLESS].map((id) =>
  hero({ id, roles: ["Durable", "Initiator"] })
);

function inputs(over: Partial<Parameters<typeof suggestBans>[0]> = {}) {
  const table = meta(Object.fromEntries(heroes.map((h) => [h.id, 0.5])));
  return {
    heroes,
    meta: table,
    matchups: matchup({
      [GOOD]: { [COMMON]: [50000, 0.46], [RARE]: [50000, 0.44], [HARMLESS]: [50000, 0.52] },
      [WEAK]: { [HARMLESS]: [50000, 0.4] },
    }),
    rolePrior: {
      3: { [GOOD]: 5000, [WEAK]: 5000 },
      1: { [COMMON]: 9800, [RARE]: 200 },
    },
    roleWinRate: (id: number) => ({ rate: id === GOOD ? 0.53 : 0.46 }),
    role: 3,
    ...over,
  };
}

describe("ban suggestions", () => {
  it("puts a common counter above a harsher rare one", () => {
    expect(suggestBans(inputs()).map((row) => row.heroId)).toEqual([COMMON, RARE]);
  });

  it("says which good picks it hurts, and ignores harm to weak ones", () => {
    const [first] = suggestBans(inputs());
    expect(first.hurts.map((pair) => pair.heroId)).toEqual([GOOD]);
    expect(first.hurts[0].points).toBeLessThan(-3);
    expect(suggestBans(inputs()).some((row) => row.heroId === HARMLESS)).toBe(false);
  });

  it("never bans a good pick for your own role", () => {
    const rows = suggestBans(
      inputs({ matchups: matchup({ [GOOD]: { [WEAK]: [50000, 0.4] }, [WEAK]: { [GOOD]: [50000, 0.4] } }), roleWinRate: () => ({ rate: 0.53 }) })
    );
    expect(rows).toEqual([]);
  });

  it("treats a hero pros play on the offlane as one of your picks", () => {
    const over = { rolePrior: { 3: { [WEAK]: 5000 }, 1: { [COMMON]: 9800, [RARE]: 200 } } };
    expect(suggestBans(inputs(over))).toEqual([]);
    const rows = suggestBans(inputs({ ...over, proRecords: { [`${GOOD}-3`]: { games: 30 } } }));
    expect(rows[0].hurts.map((pair) => pair.heroId)).toEqual([GOOD]);
  });

  it("covers every role at once, and returns nothing without data", () => {
    expect(suggestBans(inputs({ role: 0 })).length).toBeGreaterThan(0);
    expect(suggestBans(inputs({ rolePrior: {} }))).toEqual([]);
    expect(suggestBans(inputs({ meta: {}, matchups: {} }))).toEqual([]);
  });
});

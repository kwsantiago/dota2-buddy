import { describe, expect, it } from "vitest";
import { coreBuild } from "../src/engine/items.js";
import { laneSampleFromStratz } from "../src/data/stratz_lanes.js";

const catalog = new Map([
  [63, { name: "power_treads", label: "Power Treads", cost: 1400 }],
  [48, { name: "travel_boots", label: "Boots of Travel", cost: 2500 }],
  [236, { name: "dragon_lance", label: "Dragon Lance", cost: 1900 }],
  [36, { name: "magic_wand", label: "Magic Wand", cost: 450 }],
  [102, { name: "force_staff", label: "Force Staff", cost: 2200 }],
]);
const finished = new Set([63, 48, 236, 102]);

describe("laneSampleFromStratz", () => {
  it("keeps the lane's finished items and the boot people buy", () => {
    const sample = laneSampleFromStratz(
      47,
      1000,
      [
        { itemId: 236, matchCount: 400, winCount: 220, time: 12 },
        { itemId: 236, matchCount: 40, winCount: 10, time: 30 },
        { itemId: 36, matchCount: 800, winCount: 400, time: 2 },
        { itemId: 102, matchCount: 50, winCount: 28, time: 18 },
      ],
      [
        { itemId: 63, matchCount: 600, winCount: 300 },
        { itemId: 48, matchCount: 200, winCount: 110 },
      ],
      catalog,
      finished
    );
    expect(sample).not.toBeNull();
    expect(sample?.sampleMatches).toBe(1000);
    expect(sample?.pairs).toEqual([]);
    const lance = sample?.items.find((item) => item.itemId === 236);
    expect(lance?.withGames).toBe(440);
    expect(lance?.withWins).toBe(230);
    expect(lance?.medianTime).toBe(720);
    expect(sample?.items.some((item) => item.itemId === 36)).toBe(false);

    const build = coreBuild(sample!, new Map());
    expect(build?.items.map((item) => item.label)).toEqual([
      "Power Treads",
      "Dragon Lance",
      "Force Staff",
    ]);
  });

  it("skips a lane with fewer than 100 games", () => {
    expect(laneSampleFromStratz(47, 40, [], [], catalog, finished)).toBeNull();
  });
});

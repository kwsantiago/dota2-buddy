import { describe, expect, it } from "vitest";
import { itemSampleSql, skillOrder, skillRows } from "../src/data/item_sample.js";
import { coreBuild, rankItems, type ItemSample, type SampleItem } from "../src/engine/items.js";

function item(partial: Partial<SampleItem> & Pick<SampleItem, "itemId">): SampleItem {
  return {
    name: "nullifier",
    label: "Nullifier",
    cost: 4350,
    games: 100,
    wins: 50,
    withGames: 40,
    withWins: 25,
    ...partial,
  };
}

const base: ItemSample = {
  heroId: 42,
  sampleMatches: 100,
  standardBuilds: [],
  items: [item({ itemId: 225 })],
  pairs: [
    {
      itemId: 225,
      otherHeroId: 1,
      relation: "enemy",
      games: 40,
      wins: 20,
      withGames: 20,
      withWins: 15,
    },
  ],
};

describe("item ranking", () => {
  it("raises an item that wins more often against the enemy than outside that matchup", () => {
    const [top] = rankItems(base, { heroId: 42, enemies: [1], allies: [] });
    expect(top?.item.itemId).toBe(225);
    expect(top?.score).toBeCloseTo(14.286, 2);
    expect(top?.evidence[0]).toMatchObject({
      heroId: 1,
      relation: "enemy",
      withGames: 20,
      withoutGames: 20,
    });
  });

  it("drops an item that does not win more in the matchup", () => {
    const flat: ItemSample = {
      ...base,
      pairs: [
        {
          itemId: 225,
          otherHeroId: 1,
          relation: "enemy",
          games: 40,
          wins: 20,
          withGames: 20,
          withWins: 10,
        },
      ],
    };
    expect(rankItems(flat, { heroId: 42, enemies: [1], allies: [] })).toEqual([]);
  });

  it("does not treat one measured enemy as the whole draft", () => {
    const [top] = rankItems(base, { heroId: 42, enemies: [1, 8], allies: [] });
    expect(top?.score).toBeCloseTo(7.143, 2);
    expect(top?.enemyCoverage).toBe(1);
  });

  it("ignores a side of the matchup with fewer than fifteen games", () => {
    const thin: ItemSample = {
      ...base,
      pairs: [
        {
          itemId: 225,
          otherHeroId: 1,
          relation: "enemy",
          games: 40,
          wins: 20,
          withGames: 26,
          withWins: 16,
        },
      ],
    };
    expect(rankItems(thin, { heroId: 42, enemies: [1], allies: [] })).toEqual([]);
  });

  it("keeps the items people buy and drops one that loses more than the hero", () => {
    const sample: ItemSample = {
      heroId: 42,
      sampleMatches: 200,
      standardBuilds: [],
      items: [
        item({ itemId: 50, name: "phase_boots", label: "Phase Boots", cost: 1500, withGames: 180, withWins: 90 }),
        item({ itemId: 1, name: "blink", label: "Blink Dagger", cost: 2250, withGames: 150, withWins: 80 }),
        item({ itemId: 137, name: "radiance", label: "Radiance", cost: 4700, withGames: 140, withWins: 78 }),
        item({ itemId: 151, name: "armlet", label: "Armlet of Mordiggian", cost: 2500, withGames: 100, withWins: 40 }),
        item({ itemId: 168, name: "desolator", label: "Desolator", cost: 3500, withGames: 70, withWins: 35 }),
        item({ itemId: 116, name: "black_king_bar", label: "Black King Bar", cost: 4050, withGames: 60, withWins: 36 }),
      ],
      pairs: [],
    };
    const labels = coreBuild(sample, new Map())?.items.map((entry) => entry.label);
    expect(labels).toEqual(["Phase Boots", "Blink Dagger", "Radiance", "Black King Bar"]);
  });

  it("keeps a common item when the position sample is small", () => {
    const sample: ItemSample = {
      heroId: 32,
      sampleMatches: 60,
      standardBuilds: [],
      items: [
        item({ itemId: 63, name: "power_treads", label: "Power Treads", cost: 1400, withGames: 56, withWins: 30 }),
        item({ itemId: 174, name: "diffusal_blade", label: "Diffusal Blade", cost: 2500, withGames: 50, withWins: 29 }),
        item({ itemId: 170, name: "yasha", label: "Yasha", cost: 2100, withGames: 35, withWins: 19 }),
        item({ itemId: 147, name: "manta", label: "Manta Style", cost: 4600, withGames: 28, withWins: 17 }),
      ],
      pairs: [],
    };
    const labels = coreBuild(sample, new Map([[170, [147]]]))?.items.map((entry) => entry.label);
    expect(labels).toEqual(["Power Treads", "Diffusal Blade", "Manta Style"]);
  });

  it("orders the build by when the item is bought", () => {
    const sample: ItemSample = {
      heroId: 42,
      sampleMatches: 300,
      standardBuilds: [],
      items: [
        item({ itemId: 50, name: "phase_boots", label: "Phase Boots", cost: 1500, withGames: 280, withWins: 140, medianTime: 400 }),
        item({ itemId: 1, name: "blink", label: "Blink Dagger", cost: 2250, withGames: 240, withWins: 130, medianTime: 1200 }),
        item({ itemId: 137, name: "radiance", label: "Radiance", cost: 4700, withGames: 210, withWins: 120, medianTime: 900 }),
      ],
      pairs: [],
    };
    const labels = coreBuild(sample, new Map())?.items.map((entry) => entry.label);
    expect(labels).toEqual(["Phase Boots", "Radiance", "Blink Dagger"]);
  });

  it("drops a component once the upgrade is the item people finish", () => {
    const sample: ItemSample = {
      heroId: 95,
      sampleMatches: 200,
      standardBuilds: [],
      items: [
        item({ itemId: 63, name: "power_treads", label: "Power Treads", cost: 1400, withGames: 180, withWins: 90 }),
        item({ itemId: 75, name: "yasha", label: "Yasha", cost: 2100, withGames: 120, withWins: 66 }),
        item({ itemId: 154, name: "sange_and_yasha", label: "Sange and Yasha", cost: 4200, withGames: 100, withWins: 58 }),
      ],
      pairs: [],
    };
    const labels = coreBuild(sample, new Map([[75, [154]]]))?.items.map((entry) => entry.label);
    expect(labels).toEqual(["Power Treads", "Sange and Yasha"]);
  });

  it("returns nothing until an enemy is picked", () => {
    expect(rankItems(base, { heroId: 42, enemies: [], allies: [27] })).toEqual([]);
  });
});

describe("position builds", () => {
  it("filters safelane and offlane and leaves support unsplit", () => {
    expect(itemSampleSql(42, 1)).toContain("a.lane_role=1");
    expect(itemSampleSql(42, 3)).toContain("a.lane_role=3");
    expect(itemSampleSql(42, null)).not.toContain("lane_role");
    expect(itemSampleSql(42, 3)).toContain("m.lobby_type=7");
    expect(itemSampleSql(42, 3)).not.toContain("leagueid");
  });

  it("keeps the skill most players take at each level", () => {
    const names = new Map([
      [5086, "Wraithfire Blast"],
      [5087, "Bone Guard"],
      [5089, "Reincarnation"],
    ]);
    const steps = skillOrder(
      [
        { level: 1, abilityId: 5086, games: 80 },
        { level: 1, abilityId: 5087, games: 20 },
        { level: 2, abilityId: 5087, games: 70 },
        { level: 6, abilityId: 5089, games: 90 },
      ],
      (id) => names.get(id) ?? null
    );
    expect(steps.map((step) => step.name)).toEqual([
      "Wraithfire Blast",
      "Bone Guard",
      "Reincarnation",
    ]);
  });

  it("puts the points on the hero's ability icons", () => {
    const rows = skillRows(32, [
      { level: 1, name: "Blink Strike", games: 10 },
      { level: 2, name: "Tricks of the Trade", games: 10 },
      { level: 3, name: "Blink Strike", games: 10 },
      { level: 4, name: "Smoke Screen", games: 10 },
      { level: 5, name: "Blink Strike", games: 10 },
      { level: 6, name: "Cloak and Dagger", games: 10 },
      { level: 7, name: "Blink Strike", games: 10 },
    ]);
    expect(rows.map((row) => row.name)).toEqual([
      "Smoke Screen",
      "Blink Strike",
      "Tricks of the Trade",
      "Cloak and Dagger",
    ]);
    expect(rows.find((row) => row.name === "Blink Strike")?.levels).toEqual([1, 3, 5, 7]);
    expect(rows[0]?.icon).toBe("riki_smoke_screen");
  });
});

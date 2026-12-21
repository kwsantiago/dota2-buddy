import { describe, expect, it } from "vitest";
import { itemSampleSql, popularitySample, skillOrder, skillRows } from "../src/data/item_sample.js";
import {
  balancedSample,
  bestDraftItem,
  coreBuild,
  draftBuild,
  heroDraftItem,
  rankItems,
  type ItemCounts,
  type ItemSample,
  type SampleItem,
} from "../src/engine/items.js";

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

  it("keeps the boot people buy and drops the other pair", () => {
    const sample: ItemSample = {
      heroId: 47,
      sampleMatches: 1000,
      standardBuilds: [],
      items: [
        item({ itemId: 48, name: "travel_boots", label: "Boots of Travel", cost: 2500, withGames: 400, withWins: 210 }),
        item({ itemId: 63, name: "power_treads", label: "Power Treads", cost: 1400, withGames: 390, withWins: 180 }),
        item({ itemId: 108, name: "ultimate_scepter", label: "Aghanim's Scepter", cost: 4200, withGames: 450, withWins: 240 }),
        item({ itemId: 263, name: "hurricane_pike", label: "Hurricane Pike", cost: 4550, withGames: 360, withWins: 200 }),
        item({ itemId: 609, name: "aghanims_shard", label: "Aghanim's Shard", cost: 1400, withGames: 300, withWins: 180 }),
        item({ itemId: 147, name: "manta", label: "Manta Style", cost: 4550, withGames: 250, withWins: 140 }),
      ],
      pairs: [],
    };
    expect(coreBuild(sample, new Map())?.items.map((entry) => entry.label)).toEqual([
      "Boots of Travel",
      "Aghanim's Scepter",
      "Hurricane Pike",
      "Aghanim's Shard",
      "Manta Style",
    ]);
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

  it("fills a short card from the same games", () => {
    const sample: ItemSample = {
      heroId: 65,
      sampleMatches: 4000,
      standardBuilds: [],
      items: [
        item({ itemId: 180, name: "boots_of_bearing", label: "Boots of Bearing", cost: 4100, withGames: 2000, withWins: 1100 }),
        item({ itemId: 185, name: "drum_of_endurance", label: "Drum of Endurance", cost: 1650, withGames: 1700, withWins: 850 }),
        item({ itemId: 1, name: "blink", label: "Blink Dagger", cost: 2250, withGames: 1500, withWins: 720 }),
      ],
      pairs: [],
    };
    expect(coreBuild(sample, new Map())?.items.map((entry) => entry.label)).toEqual([
      "Boots of Bearing",
      "Drum of Endurance",
      "Blink Dagger",
    ]);
  });

  it("returns nothing until an enemy is picked", () => {
    expect(rankItems(base, { heroId: 42, enemies: [], allies: [27] })).toEqual([]);
  });

  it("adds the item that wins more against this enemy than it usually does", () => {
    const sample: ItemSample = {
      heroId: 42,
      sampleMatches: 300,
      standardBuilds: [],
      items: [
        item({ itemId: 50, name: "phase_boots", label: "Phase Boots", cost: 1500, withGames: 280, withWins: 140 }),
        item({ itemId: 1, name: "blink", label: "Blink Dagger", cost: 2250, withGames: 240, withWins: 130 }),
        item({ itemId: 137, name: "radiance", label: "Radiance", cost: 4700, withGames: 210, withWins: 120 }),
        item({ itemId: 609, name: "aghanims_shard", label: "Aghanim's Shard", cost: 1400, withGames: 130, withWins: 74 }),
        item({ itemId: 168, name: "desolator", label: "Desolator", cost: 3500, withGames: 80, withWins: 44 }),
      ],
      pairs: [],
    };
    const mkb = item({
      itemId: 135,
      name: "monkey_king_bar",
      label: "Monkey King Bar",
      cost: 5000,
      games: 236,
      wins: 120,
      withGames: 61,
      withWins: 45,
    });
    const labels = draftBuild(
      sample,
      new Map(),
      { heroId: 42, enemies: [44], allies: [] },
      mkb
    )?.items.map((entry) => entry.label);
    expect(labels).toEqual([
      "Phase Boots",
      "Blink Dagger",
      "Radiance",
      "Aghanim's Shard",
      "Monkey King Bar",
    ]);
  });

  it("uses this hero's games only, so another offlaner's Radiance cannot land here", () => {
    const sample: ItemSample = {
      heroId: 96,
      sampleMatches: 83,
      countsOnly: true,
      standardBuilds: [],
      items: [
        item({ itemId: 1, name: "blink", label: "Blink Dagger", cost: 2250, withGames: 83, withWins: 0, games: 83, wins: 0 }),
        item({ itemId: 114, name: "heart", label: "Heart of Tarrasque", cost: 5000, withGames: 67, withWins: 0, games: 67, wins: 0 }),
      ],
      pairs: [],
    };
    expect(heroDraftItem(sample, [1], new Map(), new Set([137, 114, 1]))).toBeNull();
    const own: ItemSample = {
      heroId: 42,
      sampleMatches: 300,
      standardBuilds: [],
      items: [
        item({
          itemId: 137,
          name: "radiance",
          label: "Radiance",
          cost: 4700,
          games: 400,
          wins: 220,
          withGames: 200,
          withWins: 110,
        }),
      ],
      pairs: [
        {
          itemId: 137,
          otherHeroId: 1,
          relation: "enemy",
          games: 100,
          wins: 50,
          withGames: 40,
          withWins: 32,
        },
      ],
    };
    const picked = heroDraftItem(own, [1], new Map(), new Set([137]));
    expect(picked?.item.label).toBe("Radiance");
    expect(picked?.evidence[0]).toMatchObject({ heroId: 1, withGames: 40 });
  });

  it("picks Lotus over boots when Lotus wins more against the enemy", () => {
    const counts = (withGames: number, withWins: number, games: number, wins: number): ItemCounts => ({
      withGames,
      withWins,
      games,
      wins,
    });
    const lotus = item({ itemId: 226, name: "lotus_orb", label: "Lotus Orb", cost: 3850 });
    const boots = item({ itemId: 180, name: "arcane_boots", label: "Arcane Boots", cost: 1400 });
    const picked = bestDraftItem(
      [
        {
          item: boots,
          enemyId: 27,
          vs: counts(62, 37, 329, 168),
          overall: counts(400, 190, 2000, 1000),
        },
        {
          item: lotus,
          enemyId: 27,
          vs: counts(51, 37, 527, 277),
          overall: counts(200, 130, 1000, 558),
        },
      ],
      new Map()
    );
    expect(picked?.item.label).toBe("Lotus Orb");
    expect(balancedSample(12, 51)).toBe(true);
    expect(balancedSample(25, 38)).toBe(false);
  });

  it("keeps the lane item when the hero sample also suggests other items", () => {
    const counted = (itemId: number, name: string, label: string, withGames: number): SampleItem =>
      item({
        itemId,
        name,
        label,
        cost: 2000,
        games: 80,
        wins: 40,
        withGames,
        withWins: Math.round(withGames * 0.7),
      });
    const sample: ItemSample = {
      heroId: 18,
      sampleMatches: 400,
      standardBuilds: [],
      items: [
        item({ itemId: 50, name: "phase_boots", label: "Phase Boots", cost: 1500, withGames: 300, withWins: 150, games: 400, wins: 200 }),
        item({ itemId: 1, name: "blink", label: "Blink Dagger", cost: 2250, withGames: 250, withWins: 130, games: 400, wins: 200 }),
        item({ itemId: 116, name: "black_king_bar", label: "Black King Bar", cost: 4050, withGames: 180, withWins: 100, games: 400, wins: 200 }),
        item({ itemId: 143, name: "basher", label: "Skull Basher", cost: 2875, withGames: 120, withWins: 70, games: 400, wins: 200 }),
        item({ itemId: 141, name: "greater_crit", label: "Daedalus", cost: 5100, withGames: 90, withWins: 55, games: 400, wins: 200 }),
        counted(225, "nullifier", "Nullifier", 40),
        counted(256, "force_staff", "Force Staff", 40),
      ],
      pairs: [225, 256].map((itemId) => ({
        itemId,
        otherHeroId: 27,
        relation: "enemy" as const,
        games: 40,
        wins: 22,
        withGames: 20,
        withWins: 18,
      })),
    };
    const lotus = item({ itemId: 226, name: "lotus_orb", label: "Lotus Orb", cost: 3850, withGames: 51, withWins: 37 });
    const labels = draftBuild(sample, new Map(), { heroId: 18, enemies: [27], allies: [] }, lotus)?.items.map(
      (entry) => entry.label
    );
    expect(labels).toContain("Lotus Orb");
  });

  it("picks Monkey King Bar when its edge against the enemy beats its usual edge", () => {
    const mkb = item({ itemId: 135, name: "monkey_king_bar", label: "Monkey King Bar", cost: 5000 });
    const sange = item({ itemId: 162, name: "sange", label: "Sange", cost: 2000 });
    const picked = bestDraftItem(
      [
        {
          item: sange,
          enemyId: 44,
          vs: { games: 239, wins: 140, withGames: 68, withWins: 50 },
          overall: { games: 1000, wins: 520, withGames: 200, withWins: 120 },
        },
        {
          item: mkb,
          enemyId: 44,
          vs: { games: 236, wins: 120, withGames: 61, withWins: 45 },
          overall: { games: 6000, wins: 3000, withGames: 600, withWins: 348 },
        },
      ],
      new Map([[162, [154]]])
    );
    expect(picked?.item.label).toBe("Monkey King Bar");
  });

  it("leaves the usual build alone when the draft is empty", () => {
    const sample: ItemSample = {
      heroId: 42,
      sampleMatches: 200,
      standardBuilds: [],
      items: [
        item({ itemId: 50, name: "phase_boots", label: "Phase Boots", cost: 1500, withGames: 180, withWins: 90 }),
        item({ itemId: 1, name: "blink", label: "Blink Dagger", cost: 2250, withGames: 150, withWins: 80 }),
        item({ itemId: 137, name: "radiance", label: "Radiance", cost: 4700, withGames: 140, withWins: 78 }),
      ],
      pairs: [],
    };
    const open = draftBuild(sample, new Map(), { heroId: 42, enemies: [], allies: [] })?.items.map((entry) => entry.label);
    expect(open).toEqual(coreBuild(sample, new Map())?.items.map((entry) => entry.label));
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

  it("builds from purchase counts when there is no match file", () => {
    const sample = popularitySample(137, {
      early_game_items: { "50": 94, "29": 92 },
      mid_game_items: { "1": 64, "609": 73, "116": 63 },
      late_game_items: { "108": 58 },
    });
    expect(sample?.countsOnly).toBe(true);
    expect(coreBuild(sample!, new Map())?.items.map((entry) => entry.label)).toEqual([
      "Phase Boots",
      "Aghanim's Shard",
      "Blink Dagger",
      "Black King Bar",
      "Aghanim's Scepter",
    ]);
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
      { level: 1, name: "Blink Strike", games: 40 },
      { level: 2, name: "Tricks of the Trade", games: 40 },
      { level: 3, name: "Blink Strike", games: 40 },
      { level: 4, name: "Smoke Screen", games: 10 },
      { level: 5, name: "Blink Strike", games: 40 },
      { level: 6, name: "Cloak and Dagger", games: 40 },
      { level: 7, name: "Blink Strike", games: 40 },
    ]);
    expect(rows.map((row) => row.name)).toEqual([
      "Blink Strike",
      "Tricks of the Trade",
      "Cloak and Dagger",
    ]);
    expect(rows.find((row) => row.name === "Blink Strike")?.levels).toEqual([1, 3, 5, 7]);
    expect(rows[0]?.icon).toBe("riki_blink_strike");
  });
});

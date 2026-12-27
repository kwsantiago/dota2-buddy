import { describe, expect, it } from "vitest";
import { isSkill, ITEMS } from "../src/data/coach.js";
import { getCoach, getHeroes, getLanes } from "../src/data/loader.js";
import { roleGames } from "../src/data/hero_shape.js";
import { OWN_BUILDS } from "../src/data/own_builds.js";
import { chooseBuild } from "../src/engine/build_choice.js";
import type { HeroBuild } from "../src/engine/coach.js";
import { playedIn } from "../src/engine/opponents.js";
import { rankedBuild, skillOrder, type RankedCounts } from "../src/engine/ranked_build.js";

const row = (abilityId: number, level: number, games = 1000) => ({ abilityId, level, games });
const counts: RankedCounts = {
  games: 1000,
  wins: 500,
  items: [],
  boots: [],
  first: [row(1, 1), row(2, 2), row(3, 4), row(4, 6), row(99, 1, 3)],
  maxed: [row(1, 7), row(2, 10), row(3, 14)],
};

describe("ranked skill order", () => {
  it("takes first points where they usually go and maxes in the usual order", () => {
    expect(skillOrder(counts, () => true)).toEqual([1, 2, 1, 3, 1, 4, 1, 2, 2, 2]);
  });

  it("ignores another hero's skill seen in a few games", () => {
    expect(skillOrder(counts, () => true)).not.toContain(99);
  });
});

describe("ranked items", () => {
  const byId = new Map(Object.entries(ITEMS).map(([key, info]) => [info.id, { key, info }]));
  const bought = (key: string, minute: number, games: number, copy = 0) => ({
    itemId: ITEMS[key].id,
    copy,
    minute,
    games,
  });

  it("orders by the usual minute, with one pair of boots", () => {
    const build = rankedBuild(
      {
        ...counts,
        items: [bought("blink", 14, 300), bought("blink", 16, 500), bought("black_king_bar", 30, 600), bought("heart", 40, 5)],
        boots: [bought("phase_boots", 8, 900), bought("power_treads", 9, 100)],
      },
      ["tango"], byId, ITEMS, () => true
    )!;
    expect(build.core.map((item) => item.key)).toEqual(["phase_boots", "blink", "black_king_bar"]);
    expect(build.core[1].minute).toBe(16);
  });

  it("lists the small lane items, and says when two are common", () => {
    const early = rankedBuild(
      {
        ...counts,
        items: [bought("bracer", 2, 700), bought("bracer", 4, 350, 1), bought("magic_wand", 3, 600), bought("tango", 1, 900), bought("wraith_band", 3, 40)],
      },
      [], byId, ITEMS, () => true
    )!.early;
    expect(early).toEqual([
      { key: "bracer", minute: 2, copies: 2 },
      { key: "magic_wand", minute: 3, copies: 1 },
    ]);
  });

  it("does not build from a handful of games", () => {
    expect(rankedBuild({ ...counts, games: 50 }, [], byId, ITEMS, () => true)).toBeNull();
  });
});

describe("choosing a build", () => {
  const make = (source: HeroBuild["source"], games = 50, skills = 10): HeroBuild => ({
    games,
    source,
    start: [],
    core: ["blink", "heart", "manta"].map((key) => ({ key, share: 1, minute: 1 })),
    skills: Array.from({ length: skills }, (_, i) => i),
  });

  it("prefers your guide, then this patch, then your rank over older games", () => {
    const pick = (own: object, league: object, ranked: object, high: object = {}) =>
      chooseBuild(1, 3, { own, league, high, ranked } as never)?.source;
    const ranked = { "1-3": make("ranked") };
    expect(pick({ "1-3": make("yours") }, { "1-3": make("patch") }, ranked)).toBe("yours");
    expect(pick({}, { "1-3": make("patch") }, ranked)).toBe("patch");
    expect(pick({}, { "1-3": make("patch", 9, 5) }, ranked)).toBe("ranked");
    expect(pick({}, { "1-3": make("older") }, ranked)).toBe("ranked");
    expect(pick({}, {}, ranked, { "1-3": make("high") })).toBe("high");
    expect(pick({}, { "1-3": make("patch") }, ranked, { "1-3": make("high") })).toBe("patch");
  });

  it("falls back to the main role and says which", () => {
    const ranked = { "1-1": make("ranked", 9000), "1-4": make("ranked", 300) };
    expect(chooseBuild(1, 3, { own: {}, league: {}, high: {}, ranked })?.fromRole).toBe(1);
  });
});

describe("choosing starting items", () => {
  const build = (source: HeroBuild["source"], start: string[], games = 50): HeroBuild => ({
    games,
    source,
    start,
    core: ["blink", "heart", "manta"].map((key) => ({ key, share: 1, minute: 1 })),
    skills: Array.from({ length: 10 }, (_, i) => i),
  });
  const start = (own: object, league: object, ranked: object) =>
    chooseBuild(1, 3, { own, league, high: {}, ranked } as never)?.start;

  it("uses pro starts before your rank, but never over your guide", () => {
    const ranked = { "1-3": build("ranked", ["a", "b", "c"]) };
    expect(start({}, { "1-3": build("patch", ["x", "y", "z"]) }, ranked)).toEqual(["x", "y", "z"]);
    expect(start({ "1-3": build("yours", ["m"]) }, {}, ranked)).toEqual(["m"]);
  });

  it("finds the main role from league games alone, and keeps Quelling Blade off a borrowed offlane start", () => {
    const league = {
      "1-1": build("patch", ["quelling_blade", "tango", "branches", "circlet"], 40),
      "1-4": build("patch", ["a", "b", "c"], 9),
    };
    const chosen = chooseBuild(1, 3, { own: {}, league, high: {}, ranked: {} } as never)!;
    expect(chosen.fromRole).toBe(1);
    expect(chosen.start).toEqual(["tango", "branches", "circlet"]);
    expect(chooseBuild(1, 2, { own: {}, league, high: {}, ranked: {} } as never)!.start).toContain("quelling_blade");
  });

  it("borrows the main role's start when this role has none", () => {
    const ranked = { "1-3": build("ranked", [], 300), "1-1": build("ranked", ["a", "b", "c"], 9000) };
    expect(start({}, {}, ranked)).toEqual(["a", "b", "c"]);
  });
});

const league = getCoach()?.builds;
const ranked = getLanes()?.builds;
const high = getLanes()?.highBuilds;

describe.skipIf(!league || !ranked || !high)("every card", () => {
  it("has a start, items, and ten real skill points for every hero in every role", () => {
    const holes: string[] = [];
    for (const hero of getHeroes()) {
      for (const role of [1, 2, 3, 4, 5]) {
        const build = chooseBuild(hero.id, role, {
          own: OWN_BUILDS,
          league: league!,
          high: high!,
          ranked: ranked!,
        });
        const items = build?.core.filter((item) => ITEMS[item.key]).length ?? 0;
        const skills = build?.skills.filter(isSkill).length ?? 0;
        const start = build?.start ?? [];
        const gold = start.reduce((sum, key) => sum + ITEMS[key].cost, 0);
        if (items < 3 || skills < 10 || start.length < 3 || gold > 600) {
          holes.push(`${hero.localizedName} ${role}: ${items} items, ${skills} skills, start ${start.join(" ")} (${gold})`);
        }
      }
    }
    expect(holes).toEqual([]);
  });

  it("keeps every real offlaner's card to how the role is played", () => {
    const records = getCoach()!.records;
    const wrong: string[] = [];
    for (const hero of getHeroes()) {
      if (!playedIn(roleGames(), hero.id, 3) && (records[`${hero.id}-3`]?.games ?? 0) < 5) continue;
      const build = chooseBuild(hero.id, 3, { own: OWN_BUILDS, league: league!, high: high!, ranked: ranked! })!;
      const gold = build.start.reduce((sum, key) => sum + ITEMS[key].cost, 0);
      const say = (what: string) => wrong.push(`${hero.localizedName}: ${what}`);
      if (![...build.start, ...(build.afterRunes ?? [])].includes("tango")) say("no Tango");
      // Pros on this hero, in this role, are the only ones who can put it there.
      const pros = league![`${hero.id}-3`];
      const byPros = pros?.source === "patch" && pros.start.join() === build.start.join();
      if (build.start.includes("quelling_blade") && !byPros) say("Quelling Blade");
      if (gold < 450) say(`only spends ${gold}`);
      if ((build.early ?? []).length === 0) say("no lane items");
      if (build.fromRole) say(`build is from position ${build.fromRole}`);
      if (build.core.some((item) => ["sange", "yasha", "kaya"].includes(item.key))) say("a part as a goal");
    }
    expect(wrong).toEqual([]);
  });
});

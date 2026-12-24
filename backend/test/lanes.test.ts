import { describe, expect, it } from "vitest";
import { ITEM_BY_ID, ITEMS } from "../src/data/coach.js";
import { startingItems } from "../src/data/stratz.js";
import { laneTable } from "../src/engine/lanes.js";

const row = (heroId: number, otherId: number, games: number, wins: number, losses: number) => ({
  heroId,
  role: 3,
  otherId,
  games,
  wins,
  losses,
});

describe("lane table", () => {
  it("keeps net lanes per 100 and the usual for the role", () => {
    const role = laneTable([row(1, 9, 1000, 500, 300), row(2, 9, 1000, 300, 500)])[3];
    expect(role.heroes[1].net).toBe(20);
    expect(role.heroes[2].net).toBe(-20);
    expect(role.usual).toBe(0);
  });

  it("pulls a thin pair toward the hero's own average", () => {
    const { versus } = laneTable([row(1, 9, 5000, 2000, 2000), row(1, 8, 5, 5, 0)])[3].heroes[1];
    expect(versus[8]).toBeGreaterThan(0);
    expect(versus[8]).toBeLessThan(15);
  });

  it("drops heroes with few lanes and rows that cannot be right", () => {
    expect(laneTable([row(1, 9, 50, 25, 20), row(2, 9, 1000, 900, 900)])).toEqual({});
  });
});

describe("starting items at your rank", () => {
  const id = (key: string) => ITEMS[key].id;

  it("fits the usual items in 600 gold, most bought first", () => {
    const rows = [
      { itemId: id("tango"), copy: 0, games: 900 },
      { itemId: id("quelling_blade"), copy: 0, games: 850 },
      { itemId: id("branches"), copy: 0, games: 800 },
      { itemId: id("branches"), copy: 1, games: 500 },
      { itemId: id("boots"), copy: 0, games: 400 },
      { itemId: id("clarity"), copy: 0, games: 50 },
    ];
    const start = startingItems(rows, 1000, 1, ITEM_BY_ID);
    expect(start).toEqual(["tango", "quelling_blade", "branches", "branches"]);
    expect(start.reduce((sum, key) => sum + ITEMS[key].cost, 0)).toBeLessThanOrEqual(600);
  });

  it("leaves Quelling Blade out on the offlane and spends the gold on stats", () => {
    const rows = ["quelling_blade", "tango", "gauntlets", "circlet"].map((key, i) => ({
      itemId: id(key),
      copy: 0,
      games: 900 - i,
    }));
    expect(startingItems(rows, 1000, 3, ITEM_BY_ID)).toEqual(["tango", "gauntlets", "circlet"]);
    expect(startingItems(rows, 1000, 1, ITEM_BY_ID)).toContain("quelling_blade");
  });

  it("says nothing from a handful of games", () => {
    expect(startingItems([{ itemId: id("tango"), copy: 0, games: 20 }], 20, 1, ITEM_BY_ID)).toEqual([]);
  });
});

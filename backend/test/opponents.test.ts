import { describe, expect, it } from "vitest";
import { enemyRoles, hiddenChances, likelyEnemies, pickLift, playedIn } from "../src/engine/opponents.js";
import { hero, matchup, meta } from "./fixtures.js";

const PA = hero({ id: 1, positions: [1] });
const AM = hero({ id: 2, positions: [1] });
const FLEX = hero({ id: 3, positions: [1, 3] });
const CM = hero({ id: 4, positions: [5] });
const prior = { 1: { 1: 900, 2: 600, 3: 500 }, 3: { 3: 500 }, 5: { 4: 1000 } };

describe("enemy roles", () => {
  it("moves a flex hero off carry once a real carry is shown", () => {
    const alone = enemyRoles([FLEX], prior).roleOf.get(3)!;
    const withCarry = enemyRoles([FLEX, PA], prior).roleOf.get(3)!;
    expect(alone[1]).toBeCloseTo(0.5, 1);
    expect(withCarry[3]).toBeGreaterThan(0.9);
  });

  it("fills every position when five are shown", () => {
    const five = [PA, AM, FLEX, CM, hero({ id: 5, positions: [2] })];
    const { open } = enemyRoles(five, prior);
    for (const chance of Object.values(open)) expect(chance).toBeCloseTo(0, 6);
  });
});

describe("pick order", () => {
  const LION = hero({ id: 7, positions: [5, 4, 2] });
  const flexible = { ...prior, 2: { 6: 900, 7: 100 }, 4: { 7: 350 }, 5: { 4: 1000, 7: 550 } };
  const mid = (shown: typeof LION[]) => enemyRoles(shown, flexible).roleOf.get(7)![2];

  it("reads an early flexible hero as a support more than a late one", () => {
    const early = mid([LION, PA, AM]);
    const late = mid([PA, AM, LION]);
    expect(early).toBeLessThan(late);
    expect(mid([LION])).toBeLessThan(0.07);
  });

  it("does not turn a real core into a support", () => {
    expect(enemyRoles([PA], prior).roleOf.get(1)![1]).toBeGreaterThan(0.95);
  });

  it("ignores the order once all five are shown", () => {
    const five = [LION, PA, FLEX, CM, hero({ id: 6, positions: [2] })];
    expect(mid(five)).toBeCloseTo(mid([...five].reverse()), 6);
  });
});

describe("who plays a role", () => {
  const prior = {
    3: { 1: 99000, 2: 250, 3: 250, 4: 100 },
    5: { 2: 1000, 3: 60000, 4: 100 },
  };

  it("takes common heroes and real flex picks, not a big hero's odd games", () => {
    expect(playedIn(prior, 1, 3)).toBe(true);
    expect(playedIn(prior, 2, 3)).toBe(true);
    expect(playedIn(prior, 3, 3)).toBe(false);
    expect(playedIn(prior, 4, 3)).toBe(false);
    expect(playedIn({ 2: prior[3], 5: prior[5] }, 2, 2)).toBe(false);
  });
});

describe("likely enemies", () => {
  it("lists the usual carries in order while the carry is hidden", () => {
    const rows = likelyEnemies([1, 5], [CM], new Set([4]), prior).filter((r) => r.role === 1);
    expect(rows.map((r) => r.heroId)).toEqual([1, 2, 3]);
    expect(rows.every((r) => !r.shown)).toBe(true);
  });

  it("covers every position asked for, in that order", () => {
    const MID = 6;
    const rows = likelyEnemies([1, 5, 2], [CM], new Set([4]), { ...prior, 2: { [MID]: 100 } });
    expect([...new Set(rows.map((r) => r.role))]).toEqual([1, 5, 2]);
    expect(rows.find((r) => r.role === 2)).toMatchObject({ heroId: MID, shown: false });
  });

  it("leaves out banned heroes and settles on a shown carry", () => {
    const banned = likelyEnemies([1, 5], [CM], new Set([4, 1]), prior);
    expect(banned.some((r) => r.heroId === 1)).toBe(false);
    const shown = likelyEnemies([1, 5], [PA], new Set([1]), prior).find((r) => r.role === 1)!;
    expect(shown).toMatchObject({ heroId: 1, shown: true });
    expect(shown.chance).toBeGreaterThan(0.9);
  });
});

describe("carry chances", () => {
  it("raises a carry people pick beside the shown support", () => {
    const table = meta({ 1: 0.5, 2: 0.5, 4: 0.5 });
    for (const row of Object.values(table)) row.pickRate = 10000;
    const allies = matchup({ 4: { 1: [40000, 0.5], 2: [10000, 0.5] } });
    const lift = pickLift({ matchups: {}, allies, meta: table }, [CM], []);
    const rows = hiddenChances({ 1: 500, 2: 500 }, new Set(), lift);
    expect(rows[0].chance).toBeGreaterThan(0.6);
    expect(rows[0].chance + rows[1].chance).toBeCloseTo(1);
  });

  it("falls back to popularity with no pair data", () => {
    const lift = pickLift({ matchups: {}, allies: {}, meta: {} }, [CM], [AM]);
    expect(lift(1)).toBe(1);
  });

  it("does not let a hero with no totals take over the odds", () => {
    const table = meta({ 1: 0.5, 4: 0.5 });
    const allies = matchup({ 4: { 1: [9000, 0.5], 2: [9000, 0.5] } });
    expect(pickLift({ matchups: {}, allies, meta: table }, [CM], [])(2)).toBe(1);
  });
});

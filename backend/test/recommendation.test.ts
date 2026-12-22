import { describe, expect, it } from "vitest";
import { recommend } from "../src/engine/recommendation.js";
import type { PlayerProfile } from "../src/types.js";
import { draft, hero, matchup, meta, profile } from "./fixtures.js";

// A small synthetic roster: three offlaners (pos 3) and three carries (pos 1).
const OFF_A = 101, OFF_B = 102, OFF_C = 103;
const CARRY_A = 201, CARRY_B = 202, CARRY_C = 203;
const ENEMY = 301;

const heroes = [
  hero({ id: OFF_A, positions: [3], roles: ["Initiator", "Durable"] }),
  hero({ id: OFF_B, positions: [3], roles: ["Durable"] }),
  hero({ id: OFF_C, positions: [3], roles: ["Nuker"] }),
  hero({ id: CARRY_A, positions: [1], roles: ["Carry", "Escape"] }),
  hero({ id: CARRY_B, positions: [1], roles: ["Carry"] }),
  hero({ id: CARRY_C, positions: [1], roles: ["Carry"] }),
  hero({ id: ENEMY, positions: [1], roles: ["Carry"] }),
];

const flatMeta = meta(
  Object.fromEntries(heroes.map((h) => [h.id, 0.5]))
);

describe("role filtering", () => {
  it("ranks every available hero, including off-role heroes, by score", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: profile({ [CARRY_A]: 5, [CARRY_B]: 5, [CARRY_C]: 5 }),
        draft: draft({ yourRole: 3 }),
        shape: {},
      },
      0
    );
    expect(recs).toHaveLength(heroes.length);
    expect(recs.some((r) => r.heroId === CARRY_A)).toBe(true);
    expect(recs.some((r) => r.heroId === OFF_A)).toBe(true);
  });

  it("keeps comfort out of that full ranking until the pool filter is on", () => {
    const recs = recommend(
      { heroes, matchups: {}, meta: flatMeta, profile: null, draft: draft({ yourRole: 3 }), shape: {} },
      0
    );
    expect(recs.length).toBe(heroes.length);
    expect(recs.some((r) => r.heroId === CARRY_A)).toBe(true);
  });

  it("includes every role when the request is all", () => {
    const recs = recommend(
      { heroes, matchups: {}, meta: flatMeta, profile: null, draft: draft({ yourRole: 0 }) },
      0
    );
    expect(recs).toHaveLength(heroes.length);
    expect(recs.some((r) => r.heroId === CARRY_A)).toBe(true);
    expect(recs.some((r) => r.heroId === OFF_A)).toBe(true);
  });

  it("keeps every hero that clears lane, scale, impact, and half the games", () => {
    const many = Array.from({ length: 16 }, (_, i) =>
      hero({ id: 900 + i, positions: [3], roles: ["Initiator", "Durable"] })
    );
    const shape = Object.fromEntries(many.map((h) => [h.id, { lane: 70, scale: 70, impact: 70 }]));
    const roleWins = Object.fromEntries(many.map((h) => [h.id, { rate: 0.55, games: 400 }]));
    const recs = recommend({
      heroes: many,
      matchups: {},
      meta: meta(Object.fromEntries(many.map((h) => [h.id, 0.55]))),
      profile: null,
      draft: draft({ yourRole: 3 }),
      shape,
      roleWins,
    });
    expect(recs).toHaveLength(16);
  });

  it("still ranks a hero who misses a check, under the heroes who clear", () => {
    const many = Array.from({ length: 16 }, (_, i) =>
      hero({ id: 900 + i, positions: [3], roles: ["Initiator", "Durable"] })
    );
    const shape = Object.fromEntries(
      many.map((h, i) => [h.id, { lane: i < 15 ? 70 : 40, scale: 70, impact: 70 }])
    );
    const roleWins = Object.fromEntries(many.map((h) => [h.id, { rate: 0.55, games: 400 }]));
    const recs = recommend({
      heroes: many,
      matchups: {},
      meta: meta(Object.fromEntries(many.map((h) => [h.id, 0.55]))),
      profile: null,
      draft: draft({ yourRole: 3 }),
      shape,
      roleWins,
    });
    expect(recs).toHaveLength(16);
    expect(recs[15]?.heroId).toBe(915);
    expect(recs[15]?.totalScore).toBeLessThan(50);
  });

  it("keeps every clearing hero after an enemy pick, even past fifteenth", () => {
    const many = Array.from({ length: 16 }, (_, i) =>
      hero({ id: 900 + i, positions: [3], roles: ["Initiator", "Durable"] })
    );
    const enemy = hero({ id: 301, positions: [1], roles: ["Carry"] });
    const shape = Object.fromEntries(many.map((h) => [h.id, { lane: 70, scale: 70, impact: 70 }]));
    const matchups = matchup(
      Object.fromEntries(many.map((h) => [h.id, { 301: [400, 0.56] }]))
    );
    const recs = recommend({
      heroes: [...many, enemy],
      matchups,
      meta: meta(Object.fromEntries([...many.map((h) => [h.id, 0.55]), [301, 0.5]])),
      profile: null,
      draft: draft({ yourRole: 3, enemyPicks: [301] }),
      shape,
    });
    expect(recs).toHaveLength(16);
    expect(recs.some((rec) => rec.heroId === 915)).toBe(true);
  });

  it("ranks the full pool for a role even when few heroes usually play it", () => {
    const recs = recommend(
      { heroes, matchups: {}, meta: flatMeta, profile: null, draft: draft({ yourRole: 5 }), shape: {} },
      0
    );
    expect(recs.length).toBe(heroes.length);
  });

  it("suggestedPosition matches the requested role when the hero can play it", () => {
    const recs = recommend(
      { heroes, matchups: {}, meta: flatMeta, profile: null, draft: draft({ yourRole: 3 }), shape: {} },
      3
    );
    for (const r of recs) expect(r.suggestedPosition).toBe(3);
  });

  it("keeps the queued role even when the hero's listed positions omit it", () => {
    const recs = recommend(
      {
        heroes: [
          ...heroes,
          hero({ id: 20, positions: [5, 4], roles: ["Support"] }),
        ],
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3 }),
      },
      0
    );
    const vengeful = recs.find((r) => r.heroId === 20);
    expect(vengeful?.suggestedPosition).toBe(3);
  });
});

describe("exclusions", () => {
  it("never recommends a hero already picked or banned by anyone", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, allyPicks: [OFF_A], enemyPicks: [OFF_B], bans: [OFF_C] }),
      },
      7
    );
    const ids = recs.map((r) => r.heroId);
    expect(ids).not.toContain(OFF_A);
    expect(ids).not.toContain(OFF_B);
    expect(ids).not.toContain(OFF_C);
  });
});

describe("counter scoring", () => {
  it("ranks a hero that beats the enemy above one that loses to it", () => {
    const recs = recommend(
      {
        heroes,
        matchups: matchup({
          [OFF_A]: { [ENEMY]: [500, 0.58] },
          [OFF_B]: { [ENEMY]: [500, 0.42] },
        }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        shape: {},
      },
      3
    );
    const a = recs.find((r) => r.heroId === OFF_A)!;
    const b = recs.find((r) => r.heroId === OFF_B)!;
    expect(a.breakdown.counterScore).toBeGreaterThan(b.breakdown.counterScore);
    expect(recs.findIndex((r) => r.heroId === OFF_A)).toBeLessThan(
      recs.findIndex((r) => r.heroId === OFF_B)
    );
  });

  // Simply winning a lot is what scoreMeta rewards, not this.
  it("scores a hero that beats everyone equally at the neutral 50", () => {
    const strong = meta({ [OFF_A]: 0.58, [OFF_B]: 0.5, [OFF_C]: 0.5, [ENEMY]: 0.5 });
    const recs = recommend(
      {
        heroes,
        matchups: matchup({ [OFF_A]: { [ENEMY]: [5000, 0.58] } }),
        meta: strong,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
      },
      3
    );
    expect(recs.find((r) => r.heroId === OFF_A)!.breakdown.counterScore).toBeCloseTo(50, 0);
  });

  it("ignores a matchup sample below the floor", () => {
    const small = recommend(
      {
        heroes,
        matchups: matchup({ [OFF_A]: { [ENEMY]: [12, 0.95] } }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
      },
      3
    ).find((r) => r.heroId === OFF_A)!.breakdown.counterScore;

    const large = recommend(
      {
        heroes,
        matchups: matchup({ [OFF_A]: { [ENEMY]: [5000, 0.95] } }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
      },
      3
    ).find((r) => r.heroId === OFF_A)!.breakdown.counterScore;

    expect(small).toBe(50);
    expect(large).toBeGreaterThan(50);
  });

  it("uses a known counter when the matchup sample is thin", () => {
    const score = recommend(
      {
        heroes,
        matchups: matchup({ [OFF_A]: { [ENEMY]: [14, 0.36] } }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        kit: { [OFF_A]: { [ENEMY]: 80 } },
      },
      3
    ).find((r) => r.heroId === OFF_A)!.breakdown.counterScore;

    expect(score).toBe(80);
  });

  it("weights a lane opponent above a hero you never lane against", () => {
    // At pos 3 you lane against pos 1 and pos 5, not against a mid.
    const laner = hero({ id: 401, positions: [1], roles: [] });
    const mid = hero({ id: 402, positions: [2], roles: [] });
    const roster = [...heroes, laner, mid];
    const matchups = matchup({
      [OFF_A]: { [laner.id]: [5000, 0.56], [mid.id]: [5000, 0.44] },
      [OFF_B]: { [laner.id]: [5000, 0.44], [mid.id]: [5000, 0.56] },
    });
    const flat = meta(Object.fromEntries(roster.map((h) => [h.id, 0.5])));
    const recs = recommend(
      {
        heroes: roster,
        matchups,
        meta: flat,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [laner.id, mid.id] }),
        shape: {},
      },
      3
    );
    const a = recs.find((r) => r.heroId === OFF_A)!.breakdown.counterScore;
    const b = recs.find((r) => r.heroId === OFF_B)!.breakdown.counterScore;
    expect(a).toBeGreaterThan(b);
  });

  it("returns the neutral score when there are no enemy picks", () => {
    const recs = recommend(
      { heroes, matchups: {}, meta: flatMeta, profile: null, draft: draft({ yourRole: 3 }) },
      3
    );
    for (const r of recs) expect(r.breakdown.counterScore).toBe(50);
  });
});

describe("lane, scale, and impact", () => {
  it("lets a hero with no note outrank a noted hero who loses the matchup", () => {
    const recs = recommend(
      {
        heroes,
        matchups: matchup({
          [OFF_A]: { [ENEMY]: [5000, 0.62] },
          [OFF_B]: { [ENEMY]: [5000, 0.38] },
        }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        shape: { [OFF_B]: { lane: 70, scale: 70, impact: 70 } },
      },
      3
    );
    expect(recs.find((r) => r.heroId === OFF_A)!.breakdown.laneScore).toBeNull();
    expect(recs.findIndex((r) => r.heroId === OFF_A)).toBeLessThan(
      recs.findIndex((r) => r.heroId === OFF_B)
    );
  });

  it("drops a hero who fails the lane even when he wins more games", () => {
    const recs = recommend(
      {
        heroes,
        matchups: matchup({
          [OFF_A]: { [ENEMY]: [800, 0.59] },
          [OFF_B]: { [ENEMY]: [800, 0.52] },
        }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        shape: {
          [OFF_A]: { lane: 30, scale: 90, impact: 60 },
          [OFF_B]: { lane: 55, scale: 60, impact: 60 },
        },
      },
      3
    );
    expect(recs[0].heroId).toBe(OFF_B);
    expect(recs[0].totalScore).toBeGreaterThan(50);
  });

  it("ranks a strong lane, scale, and impact above a higher win rate", () => {
    const recs = recommend(
      {
        heroes,
        matchups: matchup({
          [OFF_A]: { [ENEMY]: [800, 0.59] },
          [OFF_B]: { [ENEMY]: [800, 0.52] },
        }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        shape: {
          [OFF_A]: { lane: 55, scale: 60, impact: 60 },
          [OFF_B]: { lane: 95, scale: 90, impact: 90 },
        },
      },
      3
    );
    expect(recs[0].heroId).toBe(OFF_B);
    expect(recs[0].winRate).toBeLessThan(recs[1].winRate ?? 1);
    expect(recs[0].totalScore).not.toBeCloseTo((recs[0].winRate ?? 0) * 100, 0);
    expect(recs.find((row) => row.heroId === OFF_B)?.totalScore).toBeGreaterThan(50);
  });

  it("ranks a strong scale above an ordinary scale when both lanes are strong", () => {
    const recs = recommend(
      {
        heroes,
        matchups: matchup({
          [OFF_A]: { [ENEMY]: [800, 0.58] },
          [OFF_B]: { [ENEMY]: [800, 0.52] },
        }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        shape: {
          [OFF_A]: { lane: 95, scale: 53, impact: 73 },
          [OFF_B]: { lane: 88, scale: 74, impact: 98 },
        },
      },
      3
    );
    expect(recs[0].heroId).toBe(OFF_B);
  });

  it("drops a hero who loses the matchup below one who clears lane, scale, and impact", () => {
    const recs = recommend(
      {
        heroes,
        matchups: matchup({
          [OFF_A]: { [ENEMY]: [5000, 0.62] },
          [OFF_B]: { [ENEMY]: [5000, 0.38] },
        }),
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        shape: {
          [OFF_A]: { lane: 60, scale: 60, impact: 60 },
          [OFF_B]: { lane: 95, scale: 90, impact: 90 },
        },
      },
      3
    );
    const winner = recs.find((r) => r.heroId === OFF_A)!;
    const loser = recs.find((r) => r.heroId === OFF_B)!;
    expect(winner.breakdown.counterScore).toBeGreaterThanOrEqual(50);
    expect(loser.breakdown.counterScore).toBeLessThan(50);
    expect(recs.findIndex((r) => r.heroId === OFF_A)).toBeLessThan(
      recs.findIndex((r) => r.heroId === OFF_B)
    );
  });

  it("leaves overall win rate out of the order", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: meta({ [OFF_A]: 0.41, [OFF_B]: 0.53, [OFF_C]: 0.5, [ENEMY]: 0.5 }),
        profile: null,
        draft: draft({ yourRole: 3 }),
        shape: {
          [OFF_A]: { lane: 90, scale: 90, impact: 90 },
          [OFF_B]: { lane: 60, scale: 60, impact: 60 },
        },
      },
      3
    );
    expect(recs.findIndex((r) => r.heroId === OFF_A)).toBeLessThan(
      recs.findIndex((r) => r.heroId === OFF_B)
    );
    expect(recs.find((r) => r.heroId === OFF_A)!.breakdown.metaScore).toBeLessThan(50);
  });

  it("ranks a hero who wins the lane above one who loses it when the rest is equal", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3 }),
        shape: {
          [OFF_A]: { lane: 30, scale: 50, impact: 50 },
          [OFF_B]: { lane: 70, scale: 50, impact: 50 },
        },
      },
      0
    );
    expect(recs.findIndex((r) => r.heroId === OFF_B)).toBeLessThan(
      recs.findIndex((r) => r.heroId === OFF_A)
    );
    expect(recs.find((r) => r.heroId === OFF_A)!.breakdown.laneScore).toBe(30);
    expect(recs.find((r) => r.heroId === OFF_B)!.breakdown.laneScore).toBe(70);
  });

  it("orders clearers by lane, scale, and impact before the role win rate", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3 }),
        shape: {
          [OFF_A]: { lane: 90, scale: 90, impact: 90 },
          [OFF_B]: { lane: 60, scale: 60, impact: 60 },
        },
        roleWins: {
          [OFF_A]: { rate: 0.51, games: 800 },
          [OFF_B]: { rate: 0.57, games: 800 },
        },
      },
      3
    );
    expect(recs[0].heroId).toBe(OFF_A);
    expect(recs[0].totalScore).toBeGreaterThan(recs[1].totalScore);
  });

  it("orders an empty card by the role win rate among heroes who clear", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3 }),
        shape: {
          [OFF_A]: { lane: 90, scale: 90, impact: 90 },
          [OFF_B]: { lane: 60, scale: 60, impact: 60 },
          [OFF_C]: { lane: 40, scale: 90, impact: 90 },
        },
        roleWins: {
          [OFF_A]: { rate: 0.48, games: 800 },
          [OFF_B]: { rate: 0.57, games: 800 },
          [OFF_C]: { rate: 0.62, games: 800 },
        },
      },
      3
    );
    expect(recs.map((r) => r.heroId)).toEqual([OFF_B, OFF_A, OFF_C]);
    expect(recs[0].totalScore).toBeGreaterThan(50);
    expect(recs[1].totalScore).toBeLessThan(50);
    expect(recs[2].totalScore).toBeLessThan(50);
  });

  it("prefers a durable hero when the allies are soft", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, allyPicks: [CARRY_B, CARRY_C] }),
        shape: {
          [OFF_A]: { lane: 70, scale: 70, impact: 70 },
          [OFF_C]: { lane: 70, scale: 70, impact: 70 },
        },
        roleWins: {
          [OFF_A]: { rate: 0.54, games: 800 },
          [OFF_C]: { rate: 0.56, games: 800 },
        },
      },
      3
    );
    expect(recs.find((r) => r.heroId === OFF_A)!.breakdown.synergyScore).toBeGreaterThan(
      recs.find((r) => r.heroId === OFF_C)!.breakdown.synergyScore
    );
    expect(recs[0].heroId).toBe(OFF_A);
  });

  it("does not dock an offlane core for the Carry tag", () => {
    const carryCore = hero({ id: 104, positions: [3], roles: ["Carry", "Durable"] });
    const saveCore = hero({ id: 105, positions: [3], roles: ["Durable"] });
    const recs = recommend(
      {
        heroes: [...heroes, carryCore, saveCore],
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 3, allyPicks: [CARRY_B] }),
        shape: {
          [carryCore.id]: { lane: 70, scale: 70, impact: 70 },
          [saveCore.id]: { lane: 70, scale: 70, impact: 70 },
        },
        roleWins: {
          [carryCore.id]: { rate: 0.55, games: 800 },
          [saveCore.id]: { rate: 0.55, games: 800 },
        },
      },
      10
    );
    expect(recs.find((r) => r.heroId === carryCore.id)!.breakdown.synergyScore).toBe(
      recs.find((r) => r.heroId === saveCore.id)!.breakdown.synergyScore
    );
  });

  it("still docks a second carry on safelane", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({ yourRole: 1, allyPicks: [CARRY_B] }),
        shape: {
          [CARRY_A]: { lane: 70, scale: 70, impact: 70 },
          [CARRY_C]: { lane: 70, scale: 70, impact: 70 },
        },
        roleWins: {
          [CARRY_A]: { rate: 0.55, games: 800 },
          [CARRY_C]: { rate: 0.55, games: 800 },
        },
      },
      0
    );
    expect(recs.find((r) => r.heroId === CARRY_A)!.breakdown.synergyScore).toBe(32);
    expect(recs.find((r) => r.heroId === CARRY_C)!.breakdown.synergyScore).toBe(32);
  });

  it("leaves ally fit out of the score when synergy is off", () => {
    const recs = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: null,
        draft: draft({
          yourRole: 3,
          allyPicks: [CARRY_B, CARRY_C],
          factors: {
            lane: true,
            scale: true,
            impact: true,
            counter: true,
            synergy: false,
            meta: true,
            winRate: true,
          },
        }),
        shape: {
          [OFF_A]: { lane: 70, scale: 70, impact: 70 },
          [OFF_C]: { lane: 70, scale: 70, impact: 70 },
        },
        roleWins: {
          [OFF_A]: { rate: 0.54, games: 800 },
          [OFF_C]: { rate: 0.56, games: 800 },
        },
      },
      3
    );
    expect(recs[0].heroId).toBe(OFF_C);
  });
});

describe("hero pool filter", () => {
  it("leaves comfort out of the order until the filter is on", () => {
    const open = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: profile({ [OFF_A]: 5, [OFF_B]: 1 }),
        draft: draft({ yourRole: 3 }),
        shape: {
          [OFF_A]: { lane: 30, scale: 50, impact: 50 },
          [OFF_B]: { lane: 70, scale: 50, impact: 50 },
        },
      },
      0
    );
    expect(open.findIndex((r) => r.heroId === OFF_B)).toBeLessThan(
      open.findIndex((r) => r.heroId === OFF_A)
    );

    const pooled = recommend(
      {
        heroes,
        matchups: {},
        meta: flatMeta,
        profile: profile({ [OFF_A]: 5, [OFF_B]: 1, [OFF_C]: 3 }),
        draft: draft({ yourRole: 3, poolOnly: true }),
        shape: {},
      },
      5
    );
    expect(pooled.map((r) => r.heroId).sort()).toEqual([OFF_A, OFF_C]);
  });
});

describe("output invariants", () => {
  const recs = recommend(
    {
      heroes,
      matchups: matchup({ [OFF_A]: { [ENEMY]: [500, 0.58] } }),
      meta: flatMeta,
      profile: profile({ [OFF_A]: 4 }),
      draft: draft({ yourRole: 3, enemyPicks: [ENEMY], allyPicks: [CARRY_A] }),
    },
    5
  );

  it("returns scores sorted descending", () => {
    for (let i = 1; i < recs.length; i++) {
      expect(recs[i - 1].totalScore).toBeGreaterThanOrEqual(recs[i].totalScore);
    }
  });

  it("keeps every score finite and within 0..100", () => {
    for (const r of recs) {
      for (const v of [r.totalScore, ...Object.values(r.breakdown)]) {
        if (v == null) continue;
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });

  it("is deterministic across repeated calls", () => {
    const again = recommend(
      {
        heroes,
        matchups: matchup({ [OFF_A]: { [ENEMY]: [500, 0.58] } }),
        meta: flatMeta,
        profile: profile({ [OFF_A]: 4 }),
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY], allyPicks: [CARRY_A] }),
      },
      5
    );
    expect(again).toEqual(recs);
  });
});

describe("hidden enemy carry", () => {
  const SUPPORT = 501;
  const roster = [
    ...heroes,
    hero({ id: SUPPORT, positions: [5], roles: ["Support"] }),
  ];
  const carryPrior = { [CARRY_A]: 80, [CARRY_B]: 20 };
  const carryGames = { [CARRY_A]: 100, [CARRY_B]: 100 };
  const carryMeta = meta(Object.fromEntries(roster.map((h) => [h.id, 0.5])));
  const carryShape = {
    [OFF_A]: { lane: 70, scale: 70, impact: 70 },
    [OFF_B]: { lane: 70, scale: 70, impact: 70 },
    [OFF_C]: { lane: 70, scale: 70, impact: 70 },
  };
  const carryMatchups = matchup({
    [OFF_A]: { [SUPPORT]: [800, 0.52], [CARRY_A]: [800, 0.62], [CARRY_B]: [800, 0.58] },
    [OFF_B]: { [SUPPORT]: [800, 0.52], [CARRY_A]: [800, 0.38], [CARRY_B]: [800, 0.42] },
    [OFF_C]: { [SUPPORT]: [800, 0.52], [CARRY_A]: [800, 0.50], [CARRY_B]: [800, 0.50] },
  });

  it("counts the usual carry while offlane only sees supports", () => {
    const recs = recommend(
      {
        heroes: roster,
        matchups: carryMatchups,
        meta: carryMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT] }),
        shape: carryShape,
        carryPrior,
        carryGames,
      },
      3
    );
    expect(recs[0].heroId).toBe(OFF_A);
    expect(recs.find((r) => r.heroId === OFF_A)!.winRate).toBeGreaterThan(
      recs.find((r) => r.heroId === OFF_B)!.winRate ?? 0
    );
  });

  it("stops guessing the carry once a carry is picked", () => {
    const hidden = recommend(
      {
        heroes: roster,
        matchups: carryMatchups,
        meta: carryMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT] }),
        shape: carryShape,
        carryPrior,
        carryGames,
      },
      3
    );
    const shown = recommend(
      {
        heroes: roster,
        matchups: carryMatchups,
        meta: carryMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT, CARRY_A] }),
        shape: carryShape,
        carryPrior,
        carryGames,
      },
      3
    );
    expect(hidden.find((r) => r.heroId === OFF_A)!.winRate).not.toBeCloseTo(
      shown.find((r) => r.heroId === OFF_A)!.winRate ?? 0,
      3
    );
    expect(shown.find((r) => r.heroId === OFF_A)!.winRate).toBeCloseTo(0.57, 2);
  });

  it("leaves the hidden carry out of a mid draft", () => {
    const withPrior = recommend(
      {
        heroes: roster,
        matchups: carryMatchups,
        meta: carryMeta,
        profile: null,
        draft: draft({ yourRole: 2, enemyPicks: [SUPPORT] }),
        shape: carryShape,
        carryPrior,
        carryGames,
      },
      0
    );
    const without = recommend(
      {
        heroes: roster,
        matchups: carryMatchups,
        meta: carryMeta,
        profile: null,
        draft: draft({ yourRole: 2, enemyPicks: [SUPPORT] }),
        shape: carryShape,
      },
      0
    );
    expect(withPrior).toEqual(without);
  });

  it("keeps guessing the carry when the shown core is usually not the carry", () => {
    const FLEX = 601;
    const flexRoster = [
      ...roster,
      hero({ id: FLEX, positions: [1, 3], roles: ["Carry"] }),
    ];
    const flexMatchups = matchup({
      [OFF_A]: { [SUPPORT]: [800, 0.52], [FLEX]: [800, 0.51], [CARRY_A]: [800, 0.62], [CARRY_B]: [800, 0.58] },
      [OFF_B]: { [SUPPORT]: [800, 0.52], [FLEX]: [800, 0.51], [CARRY_A]: [800, 0.38], [CARRY_B]: [800, 0.42] },
      [OFF_C]: { [SUPPORT]: [800, 0.52], [FLEX]: [800, 0.51], [CARRY_A]: [800, 0.50], [CARRY_B]: [800, 0.50] },
    });
    const flexMeta = meta(Object.fromEntries(flexRoster.map((h) => [h.id, 0.5])));
    const withFlex = recommend(
      {
        heroes: flexRoster,
        matchups: flexMatchups,
        meta: flexMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT, FLEX] }),
        shape: carryShape,
        carryPrior,
        carryGames: { [FLEX]: 100, [CARRY_A]: 100, [CARRY_B]: 100 },
      },
      3
    );
    const supportOnly = recommend(
      {
        heroes: flexRoster,
        matchups: flexMatchups,
        meta: flexMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT] }),
        shape: carryShape,
        carryPrior,
        carryGames: { [FLEX]: 100, [CARRY_A]: 100, [CARRY_B]: 100 },
      },
      3
    );
    const shownCarry = recommend(
      {
        heroes: flexRoster,
        matchups: flexMatchups,
        meta: flexMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT, CARRY_A] }),
        shape: carryShape,
        carryPrior,
        carryGames: { [FLEX]: 100, [CARRY_A]: 100, [CARRY_B]: 100 },
      },
      3
    );
    const flexWithoutPrior = recommend(
      {
        heroes: flexRoster,
        matchups: flexMatchups,
        meta: flexMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT, FLEX] }),
        shape: carryShape,
      },
      3
    );
    expect(withFlex.find((r) => r.heroId === OFF_A)!.winRate).not.toBeCloseTo(
      shownCarry.find((r) => r.heroId === OFF_A)!.winRate ?? 0,
      3
    );
    expect(withFlex.find((r) => r.heroId === OFF_A)!.winRate).not.toBeCloseTo(
      flexWithoutPrior.find((r) => r.heroId === OFF_A)!.winRate ?? 0,
      3
    );
    expect(supportOnly.find((r) => r.heroId === OFF_A)!.winRate).toBeGreaterThan(0.52);
  });

  it("drops a banned carry from the hidden-carry mix", () => {
    const recs = recommend(
      {
        heroes: roster,
        matchups: carryMatchups,
        meta: carryMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT], bans: [CARRY_A] }),
        shape: carryShape,
        carryPrior,
        carryGames,
      },
      3
    );
    const open = recommend(
      {
        heroes: roster,
        matchups: carryMatchups,
        meta: carryMeta,
        profile: null,
        draft: draft({ yourRole: 3, enemyPicks: [SUPPORT] }),
        shape: carryShape,
        carryPrior,
        carryGames,
      },
      3
    );
    expect(recs.find((r) => r.heroId === OFF_A)!.winRate).toBeLessThan(
      open.find((r) => r.heroId === OFF_A)!.winRate ?? 1
    );
  });
});

describe("malformed input resilience", () => {
  it("does not throw on duplicate ids in the draft", () => {
    expect(() =>
      recommend(
        {
          heroes,
          matchups: {},
          meta: flatMeta,
          profile: null,
          draft: draft({ yourRole: 3, allyPicks: [OFF_A, OFF_A, OFF_A] }),
        },
        3
      )
    ).not.toThrow();
  });

  it("does not throw on unknown hero ids in the draft", () => {
    expect(() =>
      recommend(
        {
          heroes,
          matchups: {},
          meta: flatMeta,
          profile: null,
          draft: draft({ yourRole: 3, enemyPicks: [999999] }),
        },
        3
      )
    ).not.toThrow();
  });

  // An unguarded lookup here would throw inside the WebSocket handler.
  it("does not throw on a profile with no heroComfort", () => {
    const partial = {
      name: "partial",
      rankBracket: "legend",
      preferredRoles: [3],
      lastUpdated: "",
    } as unknown as PlayerProfile;

    expect(() =>
      recommend(
        { heroes, matchups: {}, meta: flatMeta, profile: partial, draft: draft({ yourRole: 3 }) },
        3
      )
    ).not.toThrow();
  });

  it("does not throw on a role no hero can play", () => {
    expect(() =>
      recommend(
        { heroes, matchups: {}, meta: flatMeta, profile: null, draft: draft({ yourRole: 99 }) },
        3
      )
    ).not.toThrow();
  });
});

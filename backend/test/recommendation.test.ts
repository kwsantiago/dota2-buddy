import { describe, expect, it } from "vitest";
import { recommend } from "../src/engine/recommendation.js";
import { DEFAULT_FACTORS, type PlayerProfile } from "../src/types.js";
import { draft, hero, matchup, meta, profile } from "./fixtures.js";

// A small synthetic roster: three offlaners (pos 3) and three carries (pos 1).
const OFF_A = 101, OFF_B = 102, OFF_C = 103;
const CARRY_A = 201, CARRY_B = 202, CARRY_C = 203;
const ENEMY = 301;

const heroes = [
  hero({ id: OFF_A, positions: [3], roles: ["Initiator", "Durable"] }),
  hero({ id: OFF_B, positions: [3], roles: ["Initiator", "Durable"] }),
  hero({ id: OFF_C, positions: [3], roles: ["Initiator", "Durable"] }),
  hero({ id: CARRY_A, positions: [1], roles: ["Carry", "Escape"] }),
  hero({ id: CARRY_B, positions: [1], roles: ["Carry"] }),
  hero({ id: CARRY_C, positions: [1], roles: ["Carry"] }),
  hero({ id: ENEMY, positions: [1], roles: ["Carry"] }),
];

const flatMeta = meta(
  Object.fromEntries(heroes.map((h) => [h.id, 0.5]))
);

const even = { lane: 50, scale: 50, impact: 50 };
const evenShape = { [OFF_A]: even, [OFF_B]: even, [OFF_C]: even };
const wins = (a: number, b: number) => ({
  [OFF_A]: { rate: a, games: 5000 },
  [OFF_B]: { rate: b, games: 5000 },
});
const base = { heroes, matchups: {}, meta: flatMeta, profile: null, shape: evenShape };
const find = (recs: ReturnType<typeof recommend>, id: number) => recs.find((r) => r.heroId === id)!;

describe("role filtering", () => {
  it("lists every available hero", () => {
    expect(recommend({ ...base, draft: draft({ yourRole: 3 }) })).toHaveLength(heroes.length);
    expect(recommend({ ...base, shape: undefined, draft: draft({ yourRole: 0 }) })).toHaveLength(
      heroes.length
    );
  });

  it("suggests the queued role", () => {
    for (const r of recommend({ ...base, draft: draft({ yourRole: 5 }) })) {
      expect(r.suggestedPosition).toBe(5);
    }
  });

  it("keeps heroes with no games in the role under heroes who have them", () => {
    const real = [
      hero({ id: 42, positions: [3, 1] }),
      hero({ id: 83, positions: [5, 4] }),
      hero({ id: ENEMY, positions: [5] }),
    ];
    const recs = recommend({
      heroes: real,
      matchups: matchup({ 83: { [ENEMY]: [50000, 0.6] }, 42: { [ENEMY]: [50000, 0.45] } }),
      meta: meta({ 42: 0.5, 83: 0.5, [ENEMY]: 0.5 }),
      profile: null,
      draft: draft({ yourRole: 1, enemyPicks: [ENEMY] }),
    });
    expect(recs[0].heroId).toBe(42);
    expect(recs[1].points.offRole).toBeLessThan(0);
  });
});

describe("offlane fit", () => {
  it("counts a hero pros play there, however rare it is at your rank", () => {
    const run = (games: number) =>
      find(
        recommend({
          ...base,
          rolePrior: { 3: { [OFF_B]: 100000, [OFF_A]: 5 } },
          proRecords: { [`${OFF_A}-3`]: { games } },
          draft: draft({ yourRole: 3 }),
        }),
        OFF_A
      ).points.offRole;
    expect(run(2)).toBeLessThan(0);
    expect(run(8)).toBe(0);
  });

  it("keeps a great matchup without tank or initiation under a real offlaner", () => {
    const run = (yourRole: number) =>
      recommend({
        ...base,
        shape: { ...evenShape, [CARRY_A]: even },
        matchups: matchup({ [CARRY_A]: { [ENEMY]: [50000, 0.6] } }),
        draft: draft({ yourRole, enemyPicks: [ENEMY] }),
      })[0].heroId;
    expect(run(3)).not.toBe(CARRY_A);
    expect(run(1)).toBe(CARRY_A);
  });
});

describe("hero strength and counters", () => {
  it("lets a strong counter beat a hero with a better win rate", () => {
    const recs = recommend({
      ...base,
      roleWins: wins(0.5, 0.53),
      matchups: matchup({ [OFF_A]: { [ENEMY]: [20000, 0.56] }, [OFF_B]: { [ENEMY]: [20000, 0.5] } }),
      draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
    });
    expect(recs[0].heroId).toBe(OFF_A);
  });

  it("does not forget the role win rate once an enemy is shown", () => {
    const recs = recommend({
      ...base,
      roleWins: wins(0.47, 0.55),
      matchups: matchup({ [OFF_A]: { [ENEMY]: [20000, 0.51] }, [OFF_B]: { [ENEMY]: [20000, 0.5] } }),
      draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
    });
    expect(recs[0].heroId).toBe(OFF_B);
  });

  it("counts Divine and Immortal more than this rank, and few games less", () => {
    const run = (highWins: Record<string, { wins: number; games: number }>) =>
      recommend({ ...base, roleWins: wins(0.5, 0.54), highWins, draft: draft({ yourRole: 3 }) });
    const many = run({ [`${OFF_A}-3`]: { wins: 54_000, games: 100_000 } });
    expect(many[0].heroId).toBe(OFF_A);
    const few = run({ [`${OFF_A}-3`]: { wins: 27, games: 50 } });
    expect(few[0].heroId).toBe(OFF_B);
    expect(find(few, OFF_A).points.hero).toBeCloseTo(0.1, 1);
  });

  it("gives no counter points for simply beating everyone", () => {
    const recs = recommend({
      ...base,
      meta: meta({ [OFF_A]: 0.58, [OFF_B]: 0.5, [OFF_C]: 0.5, [ENEMY]: 0.5 }),
      matchups: matchup({ [OFF_A]: { [ENEMY]: [5000, 0.58] } }),
      draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
    });
    expect(find(recs, OFF_A).points.counter).toBeCloseTo(0, 1);
  });

  it("ignores a thin matchup and shrinks a small one", () => {
    const at = (games: number) =>
      find(
        recommend({
          ...base,
          matchups: matchup({ [OFF_A]: { [ENEMY]: [games, 0.6] } }),
          draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        }),
        OFF_A
      ).points.counter;
    expect(at(50)).toBe(0);
    expect(at(1000)).toBeGreaterThan(0);
    expect(at(50000)).toBeGreaterThan(at(1000));
  });

  it("adds each shown enemy and reports them one by one", () => {
    const recs = recommend({
      ...base,
      matchups: matchup({ [OFF_A]: { [ENEMY]: [50000, 0.53], [CARRY_A]: [50000, 0.52] } }),
      draft: draft({ yourRole: 3, enemyPicks: [ENEMY, CARRY_A] }),
    });
    const row = find(recs, OFF_A);
    expect(row.matchups.map((m) => m.heroId)).toEqual([ENEMY, CARRY_A]);
    expect(row.points.counter).toBeCloseTo(row.matchups[0].points + row.matchups[1].points, 0);
  });

  it("never lets win rate outrank a real counter, however big the gap", () => {
    const recs = recommend({
      ...base,
      roleWins: wins(0.44, 0.62),
      matchups: matchup({ [OFF_A]: { [ENEMY]: [50000, 0.54] }, [OFF_B]: { [ENEMY]: [50000, 0.5] } }),
      draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
    });
    expect(recs[0].heroId).toBe(OFF_A);
    expect(find(recs, OFF_B).points.hero).toBeLessThanOrEqual(2);
  });

  it("drops win rate when its button is off", () => {
    const recs = recommend({
      ...base,
      roleWins: wins(0.45, 0.55),
      draft: draft({ yourRole: 3, factors: { ...DEFAULT_FACTORS, winRate: false } }),
    });
    expect(find(recs, OFF_A).totalScore).toBe(find(recs, OFF_B).totalScore);
  });
});

describe("your profile", () => {
  it("never moves the ranking", () => {
    const p = profile({ [OFF_A]: 5 }, { [OFF_A]: 300 });
    p.heroComfort[OFF_A].estimatedWinRate = 0.9;
    const run = (own: PlayerProfile | null) =>
      recommend({ ...base, profile: own, draft: draft({ yourRole: 3 }) });
    expect(run(p)).toEqual(run(null));
  });

  it("filters to your pool only when asked", () => {
    const p = profile({ [OFF_A]: 5, [OFF_B]: 1, [OFF_C]: 3 });
    const pooled = recommend({ ...base, profile: p, draft: draft({ yourRole: 3, poolOnly: true }) });
    expect(pooled.map((r) => r.heroId).sort()).toEqual([OFF_A, OFF_C]);
  });
});

describe("lane, scaling, and impact", () => {
  it("rewards a strength and charges the same weakness", () => {
    for (const key of ["lane", "scale", "impact"] as const) {
      const shape = { [OFF_A]: { ...even, [key]: 90 }, [OFF_B]: { ...even, [key]: 10 } };
      const recs = recommend({ ...base, shape, draft: draft({ yourRole: 3 }) });
      expect(find(recs, OFF_A).points[key]).toBeGreaterThan(0.8);
      expect(find(recs, OFF_B).points[key]).toBeCloseTo(-find(recs, OFF_A).points[key], 1);
    }
  });

  it("puts an all-round strong hero over a slightly better win rate", () => {
    const shape = { ...evenShape, [OFF_A]: { lane: 85, scale: 85, impact: 85 } };
    const recs = recommend({ ...base, shape, roleWins: wins(0.5, 0.55), draft: draft({ yourRole: 3 }) });
    expect(recs[0].heroId).toBe(OFF_A);
  });
});

describe("real lane results", () => {
  const lanes = (a: number, b: number, versusA: number) => ({
    3: {
      usual: 0,
      heroes: {
        [OFF_A]: { net: a, versus: { [ENEMY]: versusA } },
        [OFF_B]: { net: b, versus: { [ENEMY]: b } },
      },
    },
  });
  const rolePrior = { 1: { [ENEMY]: 1000 } };
  const run = (table: ReturnType<typeof lanes>, enemyPicks: number[] = [ENEMY]) =>
    recommend({ ...base, rolePrior, lanes: table, draft: draft({ yourRole: 3, enemyPicks }) });

  it("rewards the lane against this enemy, shown or likely", () => {
    for (const enemies of [[ENEMY], []]) {
      const recs = run(lanes(0, 0, 25), enemies);
      expect(find(recs, OFF_A).points.lane).toBeGreaterThan(1);
      expect(find(recs, OFF_A).laneNet).toBeGreaterThan(20);
      expect(find(recs, OFF_B).points.lane).toBe(0);
    }
  });

  it("rewards good laners and charges bad ones, up to a cap", () => {
    const recs = run(lanes(30, -80, 30));
    expect(find(recs, OFF_A).points.lane).toBeCloseTo(1.5, 1);
    expect(find(recs, OFF_B).points.lane).toBe(-2);
  });

  it("replaces the net worth stand-in instead of adding to it", () => {
    const shape = { ...evenShape, [OFF_A]: { ...even, lane: 10 } };
    const recs = recommend({ ...base, shape, rolePrior, lanes: lanes(0, 0, 0), draft: draft({ yourRole: 3 }) });
    expect(find(recs, OFF_A).points.lane).toBe(0);
  });
});

describe("allies", () => {
  it("uses measured pairs when they are loaded", () => {
    const recs = recommend({
      ...base,
      allies: matchup({ [OFF_A]: { [CARRY_B]: [50000, 0.54] }, [OFF_B]: { [CARRY_B]: [50000, 0.46] } }),
      draft: draft({ yourRole: 3, allyPicks: [CARRY_B] }),
    });
    expect(find(recs, OFF_A).points.team).toBeGreaterThan(0);
    expect(find(recs, OFF_B).points.team).toBeLessThan(0);
  });
});

describe("hidden enemies", () => {
  const matchups = matchup({
    [OFF_A]: { [CARRY_A]: [50000, 0.45], [CARRY_B]: [50000, 0.55] },
  });
  const rolePrior = { 1: { [CARRY_A]: 500, [CARRY_B]: 500 }, 5: { [ENEMY]: 1000 } };
  const run = (a: number, b: number, over: Parameters<typeof draft>[0] = {}) =>
    find(
      recommend({
        ...base,
        matchups,
        rolePrior: { 1: { [CARRY_A]: a, [CARRY_B]: b }, 5: { [ENEMY]: 1000 } },
        draft: draft({ yourRole: 3, enemyPicks: [ENEMY], ...over }),
      }),
      OFF_A
    );

  it("weights each likely carry by its chance", () => {
    expect(run(500, 500).points.counter).toBeCloseTo(0, 1);
    expect(run(100, 900).points.counter).toBeGreaterThan(2);
    expect(run(900, 100).points.counter).toBeLessThan(-2);
  });

  it("follows the bans, and stops guessing once the carry is shown", () => {
    expect(run(500, 500, { bans: [CARRY_A] }).points.counter).toBeGreaterThan(3);
    // Shown, it counts as itself and no longer as one of the likely ones.
    expect(run(900, 100, { enemyPicks: [ENEMY, CARRY_B] }).points.counter).toBeGreaterThan(4);
    expect(run(900, 100, { enemyPicks: [ENEMY, CARRY_B] }).outlook).toBeNull();
  });

  it("says how much of the likely carries is good or bad for the pick", () => {
    const { outlook } = run(300, 700);
    expect(outlook?.role).toBe(1);
    expect(outlook?.good).toBeCloseTo(0.7, 1);
    expect(outlook?.bad).toBeCloseTo(0.3, 1);
    expect(outlook?.worst.map((row) => row.heroId)).toEqual([CARRY_A]);
    expect(run(300, 700, { enemyPicks: [ENEMY, CARRY_B] }).outlook).toBeNull();
  });

  it("expects a carry that gets picked into your hero more often", () => {
    const table = meta(Object.fromEntries(heroes.map((h) => [h.id, 0.5])));
    for (const row of Object.values(table)) row.pickRate = 20000;
    const at = (games: number) =>
      find(
        recommend({
          ...base,
          meta: table,
          matchups: matchup({ [OFF_A]: { [CARRY_A]: [games, 0.45], [CARRY_B]: [14000, 0.55] } }),
          rolePrior,
          draft: draft({ yourRole: 3, enemyPicks: [ENEMY] }),
        }),
        OFF_A
      ).outlook!.bad;
    expect(at(28000)).toBeGreaterThan(at(14000) + 0.1);
  });

  it("warns about a counter still in the pool, and stops once it is banned", () => {
    const risks = (bans: number[]) =>
      find(recommend({ ...base, matchups, rolePrior, draft: draft({ yourRole: 3, bans }) }), OFF_A)
        .risks.map((r) => r.heroId);
    expect(risks([])).toEqual([CARRY_A]);
    expect(risks([CARRY_A])).toEqual([]);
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

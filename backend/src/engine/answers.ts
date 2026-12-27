import { OFFLANE, OFFLANE_SKIPS } from "./opponents.js";

// What people buy differently when a given enemy is in the game, from a year of league
// lanes. Every enemy gets a verdict: the items that change, or that nothing does.

export interface LaneGame {
  hero: number;
  role: number;
  // Patch the game was played on. Habits are only compared inside one.
  era: number;
  // First purchase of each item, and the ones already there at the horn.
  items: string[];
  start: string[];
  enemies: Array<[hero: number, lane: number | null]>;
}

export interface Change {
  key: string;
  // Share of games it is bought in with this enemy there, and what those same heroes
  // buy it in otherwise.
  rate: number;
  usual: number;
}

export interface EnemyVerdict {
  games: number;
  changes: Change[];
}

export interface AnswerData {
  generatedAt: string;
  games: number;
  versus: Record<number, EnemyVerdict>;
  // `${enemy}-${your role}`, for the starting items.
  lane: Record<string, EnemyVerdict>;
}

export const STARTERS = [
  "magic_stick", "ring_of_protection", "orb_of_venom", "blight_stone", "boots", "gauntlets",
  "circlet", "slippers", "mantle", "quelling_blade", "faerie_fire", "enchanted_mango",
];

// A hero needs this many games in a patch before it has habits to compare with.
const MIN_HABIT_GAMES = 20;
const MIN_BOUGHT = 20;
// Found this way in one half of the games, 99.7% of the changes showed up again in the
// other half.
const MIN_Z = 4;
const MIN_RATIO = 1.1;
// Smaller than this is real but not worth acting on.
const MIN_GAP = 0.02;
// Below this, finding nothing says nothing.
const MIN_VERDICT_GAMES = 300;

function verdicts(
  games: LaneGame[],
  itemsOf: (game: LaneGame) => string[],
  enemiesOf: (game: LaneGame) => number[]
): Record<number, EnemyVerdict> {
  const habits = new Map<string, { games: number; counts: Map<string, number> }>();
  const habitKey = (game: LaneGame) => `${game.hero}|${game.role}|${game.era}`;
  for (const game of games) {
    const key = habitKey(game);
    const habit = habits.get(key) ?? { games: 0, counts: new Map<string, number>() };
    habit.games += 1;
    for (const item of new Set(itemsOf(game))) {
      habit.counts.set(item, (habit.counts.get(item) ?? 0) + 1);
    }
    habits.set(key, habit);
  }

  type Tally = { seen: number; usual: number; spread: number };
  const found = new Map<number, { games: number; items: Map<string, Tally> }>();
  for (const game of games) {
    const habit = habits.get(habitKey(game))!;
    if (habit.games < MIN_HABIT_GAMES) continue;
    const bought = new Set(itemsOf(game));
    for (const enemy of new Set(enemiesOf(game))) {
      const row = found.get(enemy) ?? { games: 0, items: new Map<string, Tally>() };
      row.games += 1;
      for (const [item, count] of habit.counts) {
        const rate = count / habit.games;
        const tally = row.items.get(item) ?? { seen: 0, usual: 0, spread: 0 };
        tally.usual += rate;
        tally.spread += rate * (1 - rate);
        if (bought.has(item)) tally.seen += 1;
        row.items.set(item, tally);
      }
      found.set(enemy, row);
    }
  }

  return Object.fromEntries(
    [...found].map(([enemy, row]) => [
      enemy,
      {
        games: row.games,
        changes: [...row.items]
          .filter(
            ([, { seen, usual, spread }]) =>
              seen >= MIN_BOUGHT &&
              seen >= usual * MIN_RATIO &&
              (seen - usual) / row.games >= MIN_GAP &&
              (seen - usual) / Math.sqrt(Math.max(1, spread)) >= MIN_Z
          )
          .map(([key, { seen, usual }]) => ({
            key,
            rate: Math.round((1000 * seen) / row.games) / 1000,
            usual: Math.round((1000 * usual) / row.games) / 1000,
          }))
          .sort((a, b) => b.rate - b.usual - (a.rate - a.usual)),
      },
    ])
  );
}

// The lane you stand in decides who you meet: carries meet offlaners, mids meet mids.
const FACING: Record<number, number> = { 1: 3, 2: 2, 3: 1 };

export function buildAnswers(
  games: LaneGame[],
  parts: ReadonlySet<string>
): Omit<AnswerData, "generatedAt"> {
  const lane: Record<string, EnemyVerdict> = {};
  for (const role of [1, 2, 3]) {
    const found = verdicts(
      games.filter((game) => game.role === role),
      (game) => game.start,
      (game) => game.enemies.filter(([, at]) => at === FACING[role]).map(([hero]) => hero)
    );
    for (const [enemy, verdict] of Object.entries(found)) lane[`${enemy}-${role}`] = verdict;
  }
  return {
    games: games.length,
    versus: verdicts(
      games,
      (game) => game.items.filter((key) => !parts.has(key)),
      (game) => game.enemies.map(([hero]) => hero)
    ),
    lane,
  };
}

// Starting items worth suggesting in a role. The year of games behind these covers
// older patches, so the offlane rule has to be applied here as well.
export function startersFor(role: number): ReadonlySet<string> {
  return new Set(STARTERS.filter((key) => role !== OFFLANE || !OFFLANE_SKIPS.has(key)));
}

const MAX_ANSWERS = 5;

export interface Answer {
  key: string;
  // No numbers when the item comes from a written guide.
  against: Array<{ heroId: number; rate?: number; usual?: number }>;
}

export interface Advice {
  answers: Answer[];
  // Enemies who change nothing this hero buys, with the games that say so. `enough` is
  // false when there are too few to tell.
  quiet: Array<{ heroId: number; games: number; enough: boolean }>;
}

export function answersFor(
  verdictOf: (enemy: number) => EnemyVerdict | undefined,
  enemies: number[],
  // Items this hero really buys, so nobody is told to build something odd.
  habit: ReadonlySet<string>,
  own: Record<string, number[]> = {},
  limit = MAX_ANSWERS
): Advice {
  const found = new Map<string, Answer["against"]>();
  const add = (key: string, row: Answer["against"][number]) =>
    found.set(key, [...(found.get(key) ?? []), row]);
  const quiet: Advice["quiet"] = [];
  for (const heroId of enemies) {
    const verdict = verdictOf(heroId);
    const written = Object.keys(own).filter((key) => own[key].includes(heroId));
    const changes = (verdict?.changes ?? []).filter(
      (change) => habit.has(change.key) || written.includes(change.key)
    );
    for (const { key, rate, usual } of changes) add(key, { heroId, rate, usual });
    for (const key of written) {
      if (!changes.some((change) => change.key === key)) add(key, { heroId });
    }
    if (changes.length === 0 && written.length === 0) {
      const games = verdict?.games ?? 0;
      quiet.push({ heroId, games, enough: games >= MIN_VERDICT_GAMES });
    }
  }
  // A guide's item stands beside one bought in a tenth more of the games.
  const gap = (row: Answer["against"][number]) =>
    row.rate !== undefined && row.usual !== undefined ? row.rate - row.usual : 0.1;
  const weight = (rows: Answer["against"]) => rows.reduce((sum, row) => sum + gap(row), 0);
  const ranked = [...found].sort((a, b) => weight(b[1]) - weight(a[1]));
  // The guide's items are never the ones cut.
  const inGuide = (key: string) => own[key]?.some((id) => enemies.includes(id)) ?? false;
  const kept = new Set(
    [...ranked.filter(([key]) => inGuide(key)), ...ranked.filter(([key]) => !inGuide(key))]
      .slice(0, limit)
      .map(([key]) => key)
  );
  return {
    answers: ranked
      .filter(([key]) => kept.has(key))
      .map(([key, against]) => ({ key, against: against.sort((a, b) => gap(b) - gap(a)) })),
    quiet,
  };
}

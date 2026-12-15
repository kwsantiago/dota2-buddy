// How much more an item wins inside this draft than in the rest of the sample.
// The gap is observational. Buying the item did not necessarily cause the win.

// Both sides of the buy need a real split. A handful of games was recommending Armlet.
const MIN_GROUP = 15;
const ALLY_WEIGHT = 0.5;

export interface ItemCounts {
  games: number;
  wins: number;
  withGames: number;
  withWins: number;
}

export interface SampleItem extends ItemCounts {
  itemId: number;
  name: string;
  label: string;
  cost: number;
  medianTime?: number;
}

export interface SamplePair extends ItemCounts {
  itemId: number;
  otherHeroId: number;
  relation: "enemy" | "ally";
}

export interface StandardBuild {
  matches: number;
  wins: number;
  items: Array<{ itemId: number; name: string; label: string; cost: number }>;
}

export interface ItemSample {
  heroId: number;
  sampleMatches: number;
  standardBuilds: StandardBuild[];
  items: SampleItem[];
  pairs: SamplePair[];
}

export interface ItemContext {
  heroId: number;
  enemies: number[];
  allies: number[];
}

export interface ItemEvidence {
  heroId: number;
  relation: "enemy" | "ally";
  withGames: number;
  withoutGames: number;
  withWinRate: number;
  withoutWinRate: number;
  adjustment: number;
}

export interface ItemOption {
  item: SampleItem;
  score: number;
  enemy: number;
  ally: number;
  enemyCoverage: number;
  evidence: ItemEvidence[];
}

function contrast(row: ItemCounts): number | undefined {
  const without = row.games - row.withGames;
  if (row.withGames < MIN_GROUP || without < MIN_GROUP) return undefined;
  return row.withWins / row.withGames - (row.wins - row.withWins) / without;
}

function remainder(total: ItemCounts, part: ItemCounts): ItemCounts {
  return {
    games: total.games - part.games,
    wins: total.wins - part.wins,
    withGames: total.withGames - part.withGames,
    withWins: total.withWins - part.withWins,
  };
}

export function rankItems(data: ItemSample, context: ItemContext): ItemOption[] {
  if (data.heroId !== context.heroId || context.enemies.length === 0) return [];

  const enemies = [...new Set(context.enemies)];
  const allies = [...new Set(context.allies)].filter((id) => id !== context.heroId);
  const options: ItemOption[] = [];

  for (const item of data.items) {
    const evidence: ItemEvidence[] = [];
    for (const pair of data.pairs) {
      if (pair.itemId !== item.itemId) continue;
      const wanted = pair.relation === "enemy" ? enemies : allies;
      if (!wanted.includes(pair.otherHeroId)) continue;

      const outside = remainder(item, pair);
      const insideContrast = contrast(pair);
      const outsideContrast = contrast(outside);
      if (insideContrast === undefined || outsideContrast === undefined) continue;

      const support = Math.min(
        pair.withGames,
        pair.games - pair.withGames,
        outside.withGames,
        outside.games - outside.withGames
      );
      evidence.push({
        heroId: pair.otherHeroId,
        relation: pair.relation,
        withGames: pair.withGames,
        withoutGames: pair.games - pair.withGames,
        withWinRate: (100 * pair.withWins) / pair.withGames,
        withoutWinRate: (100 * (pair.wins - pair.withWins)) / (pair.games - pair.withGames),
        adjustment: (100 * (insideContrast - outsideContrast) * support) / (support + 50),
      });
    }

    const enemyRows = evidence.filter((row) => row.relation === "enemy");
    if (enemyRows.length === 0) continue;

    const enemy = enemyRows.reduce((sum, row) => sum + row.adjustment, 0) / enemies.length;
    const allyRows = evidence.filter((row) => row.relation === "ally");
    const allyRaw = allies.length
      ? (allyRows.reduce((sum, row) => sum + row.adjustment, 0) / allies.length) * ALLY_WEIGHT
      : 0;
    const cap = Math.abs(enemy) * ALLY_WEIGHT;
    const ally = Math.max(-cap, Math.min(cap, allyRaw));
    if (enemy > 0 && enemy + ally > 0) {
      evidence.sort((a, b) =>
        a.relation === b.relation ? b.adjustment - a.adjustment : a.relation === "enemy" ? -1 : 1
      );
      options.push({
        item,
        score: enemy + ally,
        enemy,
        ally,
        enemyCoverage: enemyRows.length,
        evidence,
      });
    }
  }

  options.sort(
    (a, b) => b.score - a.score || b.enemyCoverage - a.enemyCoverage || a.item.itemId - b.item.itemId
  );
  return options;
}

const CORE_SHARE = 0.15;
const CORE_MIN_GAMES = 15;
const WORSE_THAN_HERO = 0.025;
const UPGRADE_SHARE = 0.6;

function isBoots(name: string): boolean {
  return name.includes("boots") || name.includes("treads") || name.includes("travel");
}

// The items a hero actually buys, not one exact inventory that happened a few times.
// Drops a piece that loses more than the hero usually does, and a component once its
// upgrade is bought in most of those games.
export function coreBuild(
  sample: ItemSample,
  upgrades: Map<number, number[]>
): StandardBuild | null {
  if (sample.sampleMatches === 0 || sample.items.length === 0) return null;

  const baseline = sample.items.reduce((best, item) =>
    item.withGames > best.withGames ? item : best
  );
  const baselineWr = baseline.withWins / baseline.withGames;
  const floor = Math.max(CORE_MIN_GAMES, Math.floor(sample.sampleMatches * CORE_SHARE));
  const ranked = sample.items
    .filter((item) => item.withGames >= floor)
    .sort((a, b) => b.withGames - a.withGames);

  const kept = ranked.filter((item, index) => {
    if (isBoots(item.name)) return true;
    const wr = item.withWins / item.withGames;
    if (wr < baselineWr - WORSE_THAN_HERO) return false;
    if (index < 3) return true;
    return wr >= baselineWr + 0.01;
  });

  const byId = new Map(kept.map((item) => [item.itemId, item]));
  const pruned = kept.filter((item) => {
    const parents = upgrades.get(item.itemId) ?? [];
    return !parents.some((parentId) => {
      const parent = byId.get(parentId);
      return parent != null && parent.withGames >= item.withGames * UPGRADE_SHARE;
    });
  });

  const items = pruned
    .slice(0, 5)
    .sort((a, b) => {
      const boots = Number(!isBoots(a.name)) - Number(!isBoots(b.name));
      if (boots !== 0) return boots;
      const left = a.medianTime ?? Number.POSITIVE_INFINITY;
      const right = b.medianTime ?? Number.POSITIVE_INFINITY;
      if (left !== right) return left - right;
      return b.withGames - a.withGames;
    })
    .map((item) => ({
      itemId: item.itemId,
      name: item.name,
      label: item.label,
      cost: item.cost,
    }));

  if (items.length === 0) return null;
  return { matches: sample.sampleMatches, wins: baseline.withWins, items };
}

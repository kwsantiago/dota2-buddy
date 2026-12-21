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
  // Purchase counts have no win rate, so the build is the most bought items.
  countsOnly?: boolean;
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

const MIN_BUILD = 3;

function upgradedAway(
  item: SampleItem,
  chosen: Map<number, SampleItem>,
  upgrades: Map<number, number[]>
): boolean {
  const parents = upgrades.get(item.itemId) ?? [];
  return parents.some((parentId) => {
    const parent = chosen.get(parentId);
    return parent != null && parent.withGames >= item.withGames * UPGRADE_SHARE;
  });
}

// The items a hero actually buys, not one exact inventory that happened a few times.
// Drops a piece that loses more than the hero usually does, and a component once its
// upgrade is bought in most of those games. A card shorter than three items takes the
// next most-bought items from the same games.
export function coreBuild(
  sample: ItemSample,
  upgrades: Map<number, number[]>
): StandardBuild | null {
  if (sample.sampleMatches === 0 || sample.items.length === 0) return null;

  const baseline = sample.items.reduce((best, item) =>
    item.withGames > best.withGames ? item : best
  );
  const baselineWr = baseline.withWins / baseline.withGames;
  const floor = sample.countsOnly
    ? 1
    : Math.max(CORE_MIN_GAMES, Math.floor(sample.sampleMatches * CORE_SHARE));
  const ranked = sample.items
    .filter((item) => item.withGames >= floor)
    .sort((a, b) => b.withGames - a.withGames);
  const boot = ranked.find((item) => isBoots(item.name));

  const kept = ranked.filter((item, index) => {
    if (boot && item.itemId === boot.itemId) return true;
    if (isBoots(item.name)) return false;
    if (sample.countsOnly) return true;
    const wr = item.withWins / item.withGames;
    if (wr < baselineWr - WORSE_THAN_HERO) return false;
    if (index < 3) return true;
    return wr >= baselineWr + 0.01;
  });

  const byId = new Map(kept.map((item) => [item.itemId, item]));
  const pruned = kept.filter((item) => !upgradedAway(item, byId, upgrades));
  const chosen = [...pruned];
  if (!sample.countsOnly && chosen.length < MIN_BUILD) {
    const have = new Set(chosen.map((item) => item.itemId));
    const rest = sample.items
      .filter((item) => item.withGames >= CORE_MIN_GAMES && !have.has(item.itemId))
      .sort((a, b) => b.withGames - a.withGames);
    let bootsSeen = chosen.some((item) => isBoots(item.name));
    for (const item of rest) {
      if (chosen.length >= MIN_BUILD) break;
      if (isBoots(item.name)) {
        if (bootsSeen) continue;
        bootsSeen = true;
      }
      const pool = new Map(chosen.map((row) => [row.itemId, row]));
      if (upgradedAway(item, pool, upgrades)) continue;
      chosen.push(item);
    }
  }

  const items = chosen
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

const DRAFT_MIN_SIDE = 30;
const DRAFT_MIN_EDGE = 0.08;
const DRAFT_MIN_AGAINST = 0.15;

export function balancedSample(largestSource: number, withGames: number): boolean {
  return withGames > 0 && largestSource * 2 <= withGames;
}

export function itemEdge(row: ItemCounts): number | null {
  const without = row.games - row.withGames;
  if (row.withGames < DRAFT_MIN_SIDE || without < DRAFT_MIN_SIDE) return null;
  return row.withWins / row.withGames - (row.wins - row.withWins) / without;
}

export interface DraftRow {
  item: SampleItem;
  enemyId: number;
  vs: ItemCounts;
  overall: ItemCounts;
}

// The item that wins more against this enemy than it usually does.
// Boots stay in the core build. A component is skipped when its upgrade clears the same bar.
export function bestDraftItem(
  rows: DraftRow[],
  upgrades: Map<number, number[]>
): (DraftRow & { edge: number }) | null {
  const qualifying = rows.flatMap((row) => {
    if (isBoots(row.item.name)) return [];
    const against = itemEdge(row.vs);
    const usual = itemEdge(row.overall);
    if (against == null || usual == null || against < DRAFT_MIN_AGAINST) return [];
    const edge = against - usual;
    if (edge < DRAFT_MIN_EDGE) return [];
    return [{ ...row, edge, against }];
  });
  const ids = new Set(qualifying.map((row) => row.item.itemId));
  const open = qualifying.filter((row) => {
    const parents = upgrades.get(row.item.itemId) ?? [];
    return !parents.some((id) => ids.has(id));
  });
  open.sort((a, b) => b.against - a.against || b.vs.withGames - a.vs.withGames);
  return open[0] ?? null;
}

// One item from this hero's own games against the drafted enemies.
// Another hero's buys never count, and a purchase-count file has no win rate to use.
export function heroDraftItem(
  sample: ItemSample,
  enemies: number[],
  upgrades: Map<number, number[]>,
  finished: Set<number>
): ItemOption | null {
  if (sample.countsOnly || enemies.length === 0) return null;
  const wanted = new Set(enemies);
  const items = new Map(sample.items.map((item) => [item.itemId, item]));
  const rows: DraftRow[] = [];
  for (const pair of sample.pairs) {
    if (pair.relation !== "enemy" || !wanted.has(pair.otherHeroId)) continue;
    const item = items.get(pair.itemId);
    if (!item || !finished.has(item.itemId)) continue;
    rows.push({ item, enemyId: pair.otherHeroId, vs: pair, overall: item });
  }
  const best = bestDraftItem(rows, upgrades);
  if (!best) return null;
  const without = best.vs.games - best.vs.withGames;
  const withRate = best.vs.withWins / best.vs.withGames;
  const withoutRate = (best.vs.wins - best.vs.withWins) / without;
  return {
    item: best.item,
    score: best.edge * 100,
    enemy: best.edge * 100,
    ally: 0,
    enemyCoverage: 1,
    evidence: [
      {
        heroId: best.enemyId,
        relation: "enemy",
        withGames: best.vs.withGames,
        withoutGames: without,
        withWinRate: 100 * withRate,
        withoutWinRate: 100 * withoutRate,
        adjustment: best.edge * 100,
      },
    ],
  };
}

function cardOf(item: SampleItem): StandardBuild["items"][number] {
  return { itemId: item.itemId, name: item.name, label: item.label, cost: item.cost };
}

export function draftBuild(
  sample: ItemSample,
  upgrades: Map<number, number[]>,
  context: ItemContext,
  extra?: SampleItem | null
): StandardBuild | null {
  const base = coreBuild(sample, upgrades);
  if (!base || context.enemies.length === 0) return base;

  const gamesOf = new Map(sample.items.map((item) => [item.itemId, item.withGames]));
  const cards = new Map(base.items.map((item) => [item.itemId, item]));
  const measured = new Set<number>();
  const forced = new Set<number>();

  if (extra && !cards.has(extra.itemId)) {
    cards.set(extra.itemId, cardOf(extra));
    forced.add(extra.itemId);
  }

  const protectedIds = new Set(
    [...base.items]
      .sort((a, b) => (gamesOf.get(b.itemId) ?? 0) - (gamesOf.get(a.itemId) ?? 0))
      .slice(0, 3)
      .map((item) => item.itemId)
  );
  for (const item of cards.values()) {
    if (isBoots(item.name)) protectedIds.add(item.itemId);
  }

  let items = [...cards.values()];
  const rank = (item: StandardBuild["items"][number]) => {
    if (protectedIds.has(item.itemId) || forced.has(item.itemId)) return 0;
    if (measured.has(item.itemId)) return 1;
    return 2;
  };
  while (items.length > 5) {
    const worst = [...items].sort(
      (a, b) => rank(b) - rank(a) || (gamesOf.get(a.itemId) ?? 0) - (gamesOf.get(b.itemId) ?? 0)
    )[0];
    if (!worst || rank(worst) === 0) break;
    items = items.filter((item) => item.itemId !== worst.itemId);
  }

  const order = new Map(base.items.map((item, index) => [item.itemId, index]));
  items.sort((a, b) => (order.get(a.itemId) ?? 100) - (order.get(b.itemId) ?? 100));
  return { ...base, items };
}

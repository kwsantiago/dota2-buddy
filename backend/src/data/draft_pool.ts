import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { balancedSample, bestDraftItem, type ItemCounts, type ItemOption } from "../engine/items.js";
import { DATA_DIR } from "./loader.js";
import { HERO_POSITIONS } from "./hero_positions.js";
import { finishedItemIds, itemCatalog, itemUpgrades } from "./item_sample.js";

interface Pooled extends ItemCounts {
  maxWith: number;
}

let pooled: Map<string, Pooled> | null = null;

function add(table: Map<string, Pooled>, key: string, row: ItemCounts): void {
  const current = table.get(key) ?? { games: 0, wins: 0, withGames: 0, withWins: 0, maxWith: 0 };
  current.games += row.games;
  current.wins += row.wins;
  current.withGames += row.withGames;
  current.withWins += row.withWins;
  current.maxWith = Math.max(current.maxWith, row.withGames);
  table.set(key, current);
}

function pool(): Map<string, ItemCounts> {
  if (pooled) return pooled;
  const dir = join(DATA_DIR, "items");
  const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
  const roleHeroes = new Set<number>();
  for (const name of files) {
    const match = /^(\d+)-r\d\.json$/.exec(name);
    if (match) roleHeroes.add(Number(match[1]));
  }
  const table = new Map<string, ItemCounts>();
  for (const name of files) {
    if (name.includes("support") || name.includes("undefined")) continue;
    const roleFile = /^(\d+)-r(\d)\.json$/.exec(name);
    const plain = /^(\d+)\.json$/.exec(name);
    let role = 0;
    if (roleFile) {
      role = Number(roleFile[2]);
    } else if (plain) {
      if (roleHeroes.has(Number(plain[1]))) continue;
      role = HERO_POSITIONS[Number(plain[1])]?.[0] ?? 0;
    }
    if (role < 1 || role > 3) continue;
    const parsed = JSON.parse(readFileSync(join(dir, name), "utf8")) as {
      source?: string;
      data?: { pairs?: Array<ItemCounts & { itemId: number; otherHeroId: number; relation: string }> };
    };
    if (parsed.source === "purchases" || !parsed.data?.pairs) continue;
    for (const pair of parsed.data.pairs) {
      if (pair.relation !== "enemy") continue;
      add(table, `${pair.itemId}:${pair.otherHeroId}:${role}`, pair);
      add(table, `${pair.itemId}:all:${role}`, pair);
    }
  }
  pooled = table;
  return table;
}

export function draftAddition(role: number, enemies: number[]): ItemOption | null {
  if (role < 1 || role > 3 || enemies.length === 0) return null;
  const finished = new Set(finishedItemIds());
  const catalog = itemCatalog();
  const table = pool();
  const rows = [];
  for (const enemyId of new Set(enemies)) {
    for (const itemId of finished) {
      const vs = table.get(`${itemId}:${enemyId}:${role}`);
      const overall = table.get(`${itemId}:all:${role}`);
      const known = catalog.get(itemId);
      if (!vs || !overall || !known || !balancedSample(vs.maxWith, vs.withGames)) continue;
      rows.push({
        item: {
          itemId,
          name: known.name,
          label: known.label,
          cost: known.cost,
          games: vs.games,
          wins: vs.wins,
          withGames: vs.withGames,
          withWins: vs.withWins,
        },
        enemyId,
        vs,
        overall,
      });
    }
  }
  const best = bestDraftItem(rows, itemUpgrades());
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

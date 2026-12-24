import type { Hero, HeroMetaTable, MatchupTable } from "../types.js";
import { ROLES, type RolePrior } from "./opponents.js";
import { NO_FIT, roleFit, type ItemShares } from "./role_fit.js";
import { MIN_ROLE_SHARE, matchupEdge } from "./recommendation.js";

export interface BanSuggestion {
  heroId: number;
  // Chance that a given team has this hero.
  chance: number;
  // Points it takes off the average good pick in your role.
  harm: number;
  hurts: Array<{ heroId: number; points: number }>;
}

interface Inputs {
  heroes: Hero[];
  matchups: MatchupTable;
  meta: HeroMetaTable;
  rolePrior: RolePrior;
  roleWinRate: (heroId: number, role: number) => { rate: number } | null;
  buys?: ItemShares;
  // 0 means any role.
  role: number;
}

const GOOD_PICK = 0.5;
const MAX_HURTS = 4;

// A ban is worth how often the hero shows up times how much it hurts what you would
// pick. Its own strength is left out: it could land on your team just as easily.
export function suggestBans(inputs: Inputs, limit = 4): BanSuggestion[] {
  const { heroes, matchups, meta, rolePrior, roleWinRate, buys, role } = inputs;
  const good = new Set<number>();
  for (const at of role === 0 ? ROLES : [role]) {
    const games = rolePrior[at] ?? {};
    const total = Object.values(games).reduce((sum, n) => sum + n, 0);
    for (const hero of heroes) {
      if ((games[hero.id] ?? 0) < total * MIN_ROLE_SHARE || total === 0) continue;
      if (roleFit(hero, at, buys) === NO_FIT) continue;
      if ((roleWinRate(hero.id, at)?.rate ?? 0) >= GOOD_PICK) good.add(hero.id);
    }
  }
  const teams = Object.values(meta).reduce((sum, row) => sum + row.pickRate, 0) / 5;
  if (good.size === 0 || teams === 0) return [];

  return heroes
    .filter((hero) => role === 0 || !good.has(hero.id))
    .map((hero) => {
      const pairs = [...good]
        .filter((id) => id !== hero.id)
        .map((id) => ({ heroId: id, points: matchupEdge(matchups, meta, id, hero.id) }));
      return {
        heroId: hero.id,
        chance: (meta[hero.id]?.pickRate ?? 0) / teams,
        harm: -pairs.reduce((sum, pair) => sum + pair.points, 0) / Math.max(1, pairs.length),
        hurts: pairs
          .filter((pair) => pair.points <= -1)
          .sort((a, b) => a.points - b.points)
          .slice(0, MAX_HURTS)
          .map((pair) => ({ ...pair, points: Math.round(pair.points * 10) / 10 })),
      };
    })
    .filter((row) => row.harm > 0 && row.hurts.length > 0)
    .sort((a, b) => b.chance * b.harm - a.chance * a.harm || a.heroId - b.heroId)
    .slice(0, limit);
}

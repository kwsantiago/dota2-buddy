import type { Hero } from "../types.js";
import { FLEX_SHARE, OFFLANE, ROLES, enemyRoles, playedIn, type RolePrior } from "./opponents.js";

// Hero -> item -> share of its league games as a core. Thin samples are left out.
export type ItemShares = Record<number, Record<string, number>>;

export type Need = "tank" | "initiator";
const NEEDS: Need[] = ["tank", "initiator"];

// Hero-role key -> league games on this patch.
export type ProRecords = Record<string, { games: number }>;

// A tank who buys one of these in at least half its games starts fights with it. On
// anyone else it is only a way to move, or Rubick would be an offlaner.
const STARTS_FIGHTS = ["blink", "harpoon"];
const USUAL_BUY = 0.5;

// The cost of a gap that is certain to stay. In ranked games a team where nobody is
// both a tank and an initiator won about 1.3 points less. This is more on purpose.
const GAP_POINTS = -2.5;
// Neither one, and pros do not play it there either.
export const NO_FIT = -15;

export function brings(hero: Hero, buys: ItemShares = {}): Record<Need, boolean> {
  const tank = hero.roles.includes("Durable");
  return {
    tank,
    initiator:
      hero.roles.includes("Initiator") ||
      (tank && STARTS_FIGHTS.some((item) => (buys[hero.id]?.[item] ?? 0) >= USUAL_BUY)),
  };
}

// Pros playing a hero there this often on this patch makes it an offlaner, however
// rare it is at your rank. With neither trait it pays for both gaps, like Windranger
// or Death Prophet.
export const PRO_OFFLANE_GAMES = 5;

export interface Team {
  allies: Hero[];
  // Chance that no teammate still to pick brings it.
  uncovered: Record<Need, number>;
}

export function teamFor(allies: Hero[], heroes: Hero[], prior: RolePrior, buys: ItemShares = {}): Team {
  // The offlane is yours, so nobody else is placed there.
  const others = Object.fromEntries(Object.entries(prior).filter(([role]) => Number(role) !== OFFLANE));
  const { open } = enemyRoles(allies, others);
  const able = new Map(heroes.map((hero) => [hero.id, brings(hero, buys)]));
  const uncovered: Record<Need, number> = { tank: 1, initiator: 1 };
  for (const role of ROLES) {
    if (role === OFFLANE) continue;
    const games = Object.entries(prior[role] ?? {});
    const total = games.reduce((sum, [, n]) => sum + n, 0);
    if (total === 0) continue;
    for (const need of NEEDS) {
      const share = games.reduce((sum, [id, n]) => sum + (able.get(Number(id))?.[need] ? n : 0), 0) / total;
      uncovered[need] *= 1 - Math.min(1, open[role]) * share;
    }
  }
  return { allies, uncovered };
}

// Common in the role at your rank, or picked there by pros on this patch. A tank who
// starts fights is an offlaner by nature, so it only needs enough games there, even
// when most of its games are elsewhere, like Faceless Void.
export function fillsRole(
  hero: Hero,
  role: number,
  prior: RolePrior,
  records: ProRecords = {},
  buys: ItemShares = {}
): boolean {
  if (playedIn(prior, hero.id, role)) return true;
  if (role !== OFFLANE) return false;
  if ((records[`${hero.id}-${role}`]?.games ?? 0) >= PRO_OFFLANE_GAMES) return true;
  const games = prior[role] ?? {};
  const total = Object.values(games).reduce((sum, n) => sum + n, 0);
  return (
    total > 0 &&
    (games[hero.id] ?? 0) / total >= FLEX_SHARE &&
    Object.values(brings(hero, buys)).every(Boolean)
  );
}

// What position 3 still has to bring, given who is on the team and who may join it.
export function roleFit(
  hero: Hero,
  role: number,
  buys: ItemShares,
  team: Team,
  proGames = 0
): { points: number; needs: Need[] } {
  if (role !== OFFLANE) return { points: 0, needs: [] };
  const own = brings(hero, buys);
  if (!own.tank && !own.initiator && proGames < PRO_OFFLANE_GAMES) {
    return { points: NO_FIT, needs: [] };
  }
  const needs = NEEDS.filter(
    (need) => !own[need] && !team.allies.some((ally) => brings(ally, buys)[need])
  );
  return { points: needs.reduce((sum, need) => sum + GAP_POINTS * team.uncovered[need], 0), needs };
}

import type { Hero } from "../types.js";
import { OFFLANE, ROLES, enemyRoles, type RolePrior } from "./opponents.js";

// Hero -> item -> share of its league games as a core. Thin samples are left out.
export type ItemShares = Record<number, Record<string, number>>;

export type Need = "tank" | "initiator";

// A tank who buys one of these in at least half its games starts fights with it. On
// anyone else it is only a way to move, or Rubick would be an offlaner.
const STARTS_FIGHTS = ["blink", "harpoon"];
const USUAL_BUY = 0.5;

// A team where nobody is both a tank and an initiator won about 1.3 points less in
// ranked games. This is the cost when that is certain, so with nobody shown yet it
// comes out near the measured number.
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
  // Chance that no teammate still to pick is both a tank and an initiator.
  uncovered: number;
}

export function teamFor(allies: Hero[], heroes: Hero[], prior: RolePrior, buys: ItemShares = {}): Team {
  // The offlane is yours, so nobody else is placed there.
  const others = Object.fromEntries(Object.entries(prior).filter(([role]) => Number(role) !== OFFLANE));
  const { open } = enemyRoles(allies, others);
  const both = new Set(
    heroes.filter((hero) => Object.values(brings(hero, buys)).every(Boolean)).map((hero) => hero.id)
  );
  let uncovered = 1;
  for (const role of ROLES) {
    if (role === OFFLANE) continue;
    const games = Object.entries(prior[role] ?? {});
    const total = games.reduce((sum, [, n]) => sum + n, 0);
    if (total === 0) continue;
    const share = games.reduce((sum, [id, n]) => sum + (both.has(Number(id)) ? n : 0), 0) / total;
    uncovered *= 1 - Math.min(1, open[role]) * share;
  }
  return { allies, uncovered };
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
  const needs = (["tank", "initiator"] as const).filter(
    (need) => !own[need] && !team.allies.some((ally) => brings(ally, buys)[need])
  );
  return { points: needs.length > 0 ? GAP_POINTS * needs.length * team.uncovered : 0, needs };
}

import type { Hero } from "../types.js";

// Hero -> item -> share of its league games as a core. Thin samples are left out.
export type ItemShares = Record<number, Record<string, number>>;

const OFFLANE = 3;
// Bought in at least half its games, the item is how the hero starts fights.
const STARTS_FIGHTS = ["blink", "harpoon"];
const USUAL_BUY = 0.5;

// An offlaner stands in front and starts the fight. One of the two costs points, so
// it takes a very good draft. Neither goes under every hero who fits.
export const HALF_FIT = -2;
export const NO_FIT = -15;

export function roleFit(hero: Hero, role: number, buys: ItemShares = {}): number {
  if (role !== OFFLANE) return 0;
  const tank = hero.roles.includes("Durable");
  const initiator =
    hero.roles.includes("Initiator") ||
    STARTS_FIGHTS.some((item) => (buys[hero.id]?.[item] ?? 0) >= USUAL_BUY);
  if (tank && initiator) return 0;
  return tank || initiator ? HALF_FIT : NO_FIT;
}

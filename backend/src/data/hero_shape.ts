// 70 is strong, 50 is ordinary, 30 is a real weakness.
// Measured games override these notes. Lane is net worth at 10 minutes, and a hero within one wave of the middle still lanes. Scale is whether the long game holds up. Impact is the best of tower damage, hero damage, disable time, and stun time. A hero with none of those stays blank.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rankScore } from "../engine/rank.js";

export interface HeroShape {
  lane: number;
  scale: number;
  impact: number;
}

export interface RoleWin {
  wins: number;
  games: number;
}

export const HERO_SHAPE: Record<number, HeroShape> = {
  2: { lane: 70, scale: 50, impact: 70 }, // Axe
  4: { lane: 60, scale: 50, impact: 60 }, // Bloodseeker
  14: { lane: 50, scale: 40, impact: 60 }, // Pudge
  16: { lane: 70, scale: 50, impact: 70 }, // Sand King
  27: { lane: 60, scale: 40, impact: 70 }, // Shadow Shaman
  32: { lane: 70, scale: 70, impact: 70 }, // Riki
  35: { lane: 70, scale: 70, impact: 60 }, // Sniper
  38: { lane: 70, scale: 60, impact: 70 }, // Beastmaster
  42: { lane: 60, scale: 70, impact: 70 }, // Wraith King
  43: { lane: 70, scale: 70, impact: 70 }, // Death Prophet
  50: { lane: 50, scale: 30, impact: 30 }, // Dazzle
  51: { lane: 70, scale: 40, impact: 70 }, // Clockwerk
  53: { lane: 60, scale: 70, impact: 70 }, // Nature's Prophet
  55: { lane: 70, scale: 40, impact: 70 }, // Dark Seer
  57: { lane: 70, scale: 40, impact: 50 }, // Omniknight
  60: { lane: 70, scale: 40, impact: 60 }, // Night Stalker
  65: { lane: 60, scale: 40, impact: 70 }, // Batrider
  67: { lane: 30, scale: 70, impact: 70 }, // Spectre
  68: { lane: 60, scale: 30, impact: 60 }, // Ancient Apparition
  70: { lane: 70, scale: 50, impact: 70 }, // Ursa
  75: { lane: 50, scale: 60, impact: 70 }, // Silencer
  77: { lane: 70, scale: 60, impact: 70 }, // Lycan
  81: { lane: 70, scale: 70, impact: 60 }, // Chaos Knight
  84: { lane: 70, scale: 50, impact: 60 }, // Ogre Magi
  88: { lane: 60, scale: 30, impact: 70 }, // Nyx Assassin
  95: { lane: 70, scale: 70, impact: 70 }, // Troll Warlord
  97: { lane: 60, scale: 60, impact: 70 }, // Magnus
  99: { lane: 70, scale: 50, impact: 50 }, // Bristleback
  102: { lane: 70, scale: 70, impact: 70 }, // Abaddon
  103: { lane: 60, scale: 50, impact: 70 }, // Elder Titan
  104: { lane: 70, scale: 70, impact: 70 }, // Legion Commander
  110: { lane: 70, scale: 40, impact: 70 }, // Phoenix
  114: { lane: 70, scale: 70, impact: 70 }, // Monkey King
};

// A stored matchup with fewer games than this is noise.
export const MATCHUP_SAMPLE_FLOOR = 100;

let measuredCache: Record<number, HeroShape> | null = null;
let roleCache: Record<number, Record<number, HeroShape>> | null = null;
let roleWinCache: Record<number, Record<number, RoleWin>> | null = null;
let roleGamesCache: Record<number, Record<number, number>> | null = null;

export function forgetShapes(): void {
  measuredCache = null;
  roleCache = null;
  roleWinCache = null;
  roleGamesCache = null;
}

function validShape(shape: HeroShape | undefined): shape is HeroShape {
  return (
    typeof shape?.lane === "number" &&
    typeof shape.scale === "number" &&
    typeof shape.impact === "number"
  );
}

// The file keeps a hero's best of four stats, which calls nearly every core strong.
// Ranking that inside the role puts the middle back at 50.
export function rankImpact(heroes: Record<number, HeroShape>): Record<number, HeroShape> {
  const values = Object.values(heroes).map((shape) => shape.impact);
  return Object.fromEntries(
    Object.entries(heroes).map(([id, shape]) => [
      id,
      { ...shape, impact: rankScore(shape.impact, values) },
    ])
  );
}

function loadRoles(): Record<number, Record<number, HeroShape>> {
  if (roleCache) return roleCache;
  try {
    const path = join(dirname(fileURLToPath(import.meta.url)), "../../data/hero_shape.json");
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as {
      roles?: Record<string, Record<string, HeroShape>>;
    };
    const out: Record<number, Record<number, HeroShape>> = {};
    for (const [role, heroes] of Object.entries(parsed.roles ?? {})) {
      const roleOut: Record<number, HeroShape> = {};
      for (const [id, shape] of Object.entries(heroes)) {
        if (!validShape(shape)) continue;
        roleOut[Number(id)] = shape;
      }
      out[Number(role)] = rankImpact(roleOut);
    }
    roleCache = out;
    return out;
  } catch {
    return {};
  }
}

// The queued role. A hero with no games there has no shape.
export function roleShape(heroId: number, role: number): HeroShape | null {
  return loadRoles()[role]?.[heroId] ?? null;
}

function loadRoleWins(): Record<number, Record<number, RoleWin>> {
  if (roleWinCache) return roleWinCache;
  try {
    const path = join(dirname(fileURLToPath(import.meta.url)), "../../data/hero_shape.json");
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as {
      roleWins?: Record<string, Record<string, RoleWin>>;
    };
    const out: Record<number, Record<number, RoleWin>> = {};
    for (const [role, heroes] of Object.entries(parsed.roleWins ?? {})) {
      const roleOut: Record<number, RoleWin> = {};
      for (const [id, row] of Object.entries(heroes)) {
        if (typeof row?.wins !== "number" || typeof row?.games !== "number") continue;
        if (row.games <= 0 || row.wins < 0 || row.wins > row.games) continue;
        roleOut[Number(id)] = { wins: row.wins, games: row.games };
      }
      out[Number(role)] = roleOut;
    }
    roleWinCache = out;
    return out;
  } catch {
    return {};
  }
}

// Games in the queued role that reached minute 15.
export function roleWinRate(
  heroId: number,
  role: number
): { rate: number; games: number } | null {
  const row = loadRoleWins()[role]?.[heroId];
  if (!row) return null;
  return { rate: row.wins / row.games, games: row.games };
}

// Role -> hero -> games, for guessing who plays where. Archon ranked All Pick, or the
// win rate games when the file is from before those were kept.
export function roleGames(): Record<number, Record<number, number>> {
  roleGamesCache ??= loadRoleGames() ?? gamesFromWins();
  return roleGamesCache;
}

function loadRoleGames(): Record<number, Record<number, number>> | null {
  try {
    const path = join(dirname(fileURLToPath(import.meta.url)), "../../data/hero_shape.json");
    const { roleGames } = JSON.parse(readFileSync(path, "utf-8")) as {
      roleGames?: Record<string, Record<string, number>>;
    };
    if (!roleGames) return null;
    return Object.fromEntries(
      Object.entries(roleGames).map(([role, heroes]) => [
        Number(role),
        Object.fromEntries(
          Object.entries(heroes).filter(([, games]) => Number.isInteger(games) && games > 0)
        ),
      ])
    );
  } catch {
    return null;
  }
}

function gamesFromWins(): Record<number, Record<number, number>> {
  return Object.fromEntries(
    Object.entries(loadRoleWins()).map(([role, heroes]) => [
      role,
      Object.fromEntries(Object.entries(heroes).map(([id, row]) => [id, row.games])),
    ])
  );
}

function measuredShape(): Record<number, HeroShape> {
  if (measuredCache) return measuredCache;
  try {
    const path = join(dirname(fileURLToPath(import.meta.url)), "../../data/hero_shape.json");
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as {
      heroes?: Record<string, HeroShape>;
    };
    const out: Record<number, HeroShape> = {};
    for (const [id, shape] of Object.entries(parsed.heroes ?? {})) {
      if (!validShape(shape)) continue;
      out[Number(id)] = { lane: shape.lane, scale: shape.scale, impact: shape.impact };
    }
    measuredCache = out;
    return out;
  } catch {
    return {};
  }
}

// Games first. A handwritten note fills a hero the file does not cover.
export function activeShape(): Record<number, HeroShape> {
  return { ...HERO_SHAPE, ...measuredShape() };
}

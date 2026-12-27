import type { HeroBuild } from "../engine/coach.js";
import type { Slot } from "../engine/draft_build.js";

const WRAITHFIRE_BLAST = 5086;
const BONE_GUARD = 5087;
const MORTAL_STRIKE = 5088;
const REINCARNATION = 5089;

const WRAITH_KING = {
  games: 0,
  source: "yours" as const,
  early: [
    { key: "bracer", minute: 2, copies: 1 },
    { key: "magic_wand", minute: 4, copies: 1 },
  ],
  skills: [
    WRAITHFIRE_BLAST,
    BONE_GUARD,
    BONE_GUARD,
    MORTAL_STRIKE,
    BONE_GUARD,
    REINCARNATION,
    BONE_GUARD,
    MORTAL_STRIKE,
    MORTAL_STRIKE,
    MORTAL_STRIKE,
  ],
};

const wraithKingCore = (radiance: number) => [
  { key: "phase_boots", share: 1, minute: 7 },
  { key: "radiance", share: 1, minute: radiance },
  { key: "blink", share: 1, minute: 23 },
  { key: "black_king_bar", share: 1, minute: 32 },
  { key: "assault", share: 1, minute: 34 },
];

// Written guides beat league games, which rarely have this hero.
export const OWN_BUILDS: Record<string, HeroBuild> = {
  // The guide lists a second Iron Branch, 40 gold more than you start with.
  "42-1": {
    ...WRAITH_KING,
    start: ["branches", "gauntlets", "magic_stick", "quelling_blade", "tango"],
    core: wraithKingCore(16),
  },
  // No Quelling Blade on the offlane, which leaves room for both branches.
  "42-3": {
    ...WRAITH_KING,
    start: ["branches", "branches", "gauntlets", "magic_stick", "tango"],
    core: wraithKingCore(17),
  },
};

// The situational items in the same guide: item -> enemies it is for.
const WRAITH_KING_ANSWERS: Record<string, number[]> = {
  monkey_king_bar: [44, 21], // Phantom Assassin, Windranger
  mjollnir: [12, 89, 81, 109], // Phantom Lancer, Naga Siren, Chaos Knight, Terrorblade
  black_king_bar: [38, 26, 27, 85, 37, 70, 95, 28], // Beastmaster, Lion, Shadow Shaman, Undying, Warlock, Ursa, Troll Warlord, Slardar
  blink: [6, 35, 25], // Drow Ranger, Sniper, Lina
};

// Where the ones outside the core go.
const WRAITH_KING_SLOTS: Record<string, Slot> = {
  mjollnir: { side: "before", of: "blink" },
  monkey_king_bar: { side: "after", of: "blink" },
};

export const OWN_SLOTS: Record<number, Record<string, Slot>> = { 42: WRAITH_KING_SLOTS };

export const OWN_ANSWERS: Record<number, Record<string, number[]>> = { 42: WRAITH_KING_ANSWERS };

// 70 is strong, 50 is ordinary, 30 is a real weakness.
// Heroes not listed stay at 50 until there is a reason to move them.
export interface HeroShape {
  lane: number;
  scale: number;
  impact: number;
}

export const NEUTRAL_SHAPE: HeroShape = { lane: 50, scale: 50, impact: 50 };

export const HERO_SHAPE: Record<number, HeroShape> = {
  16: { lane: 70, scale: 30, impact: 70 }, // Sand King
  27: { lane: 60, scale: 40, impact: 70 }, // Shadow Shaman
  32: { lane: 70, scale: 70, impact: 70 }, // Riki
  35: { lane: 70, scale: 70, impact: 60 }, // Sniper
  42: { lane: 40, scale: 70, impact: 70 }, // Wraith King
  50: { lane: 50, scale: 30, impact: 30 }, // Dazzle
  55: { lane: 70, scale: 30, impact: 70 }, // Dark Seer
  57: { lane: 70, scale: 30, impact: 30 }, // Omniknight
  60: { lane: 70, scale: 30, impact: 60 }, // Night Stalker
  67: { lane: 30, scale: 70, impact: 70 }, // Spectre
  68: { lane: 60, scale: 30, impact: 60 }, // Ancient Apparition
  75: { lane: 50, scale: 60, impact: 70 }, // Silencer
  88: { lane: 60, scale: 30, impact: 70 }, // Nyx Assassin
  95: { lane: 70, scale: 70, impact: 70 }, // Troll Warlord
  102: { lane: 70, scale: 50, impact: 70 }, // Abaddon
  104: { lane: 70, scale: 70, impact: 70 }, // Legion Commander
  114: { lane: 70, scale: 70, impact: 70 }, // Monkey King
};

// A stored matchup with fewer games than this is noise. The kit table is used instead.
export const MATCHUP_SAMPLE_FLOOR = 100;

// Counter score to use for this hero against this enemy when the sample is thin.
// Dark Seer's wall copies Anti-Mage and burns his mana.
// Anti-Mage burns the mana Wraith King needs for Reincarnation.
export const KIT_COUNTERS: Record<number, Record<number, number>> = {
  55: { 1: 80 },
  42: { 1: 30 },
};

export function shapeFor(
  heroId: number,
  table: Record<number, HeroShape> = HERO_SHAPE
): HeroShape {
  return table[heroId] ?? NEUTRAL_SHAPE;
}

// 70 is strong, 50 is ordinary, 30 is a real weakness.
// Heroes not listed stay at 50 until there is a reason to move them.
export interface HeroShape {
  lane: number;
  scale: number;
  impact: number;
}

export const NEUTRAL_SHAPE: HeroShape = { lane: 50, scale: 50, impact: 50 };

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

export function hasShape(
  heroId: number,
  table: Record<number, HeroShape> = HERO_SHAPE
): boolean {
  return Object.prototype.hasOwnProperty.call(table, heroId);
}

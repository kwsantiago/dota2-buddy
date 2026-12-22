// Maps hero ID → positions the hero commonly plays at the Crusader-Archon
// bracket. Used by the recommendation engine to filter picks by role.
//
// Positions: 1 = Safe Lane Carry, 2 = Mid, 3 = Offlane,
//            4 = Soft Support / Roamer, 5 = Hard Support.
//
// When a hero plays multiple roles, the primary one comes first.
// A role is listed when it is at least 15% of that hero's Crusader-Archon games.

export const HERO_POSITIONS: Record<number, number[]> = {
  1: [1],             // Anti-Mage
  2: [3],             // Axe
  3: [5, 4],             // Bane
  4: [1, 2],             // Bloodseeker
  5: [5, 4],             // Crystal Maiden
  6: [1],             // Drow Ranger
  7: [2, 3, 4],             // Earthshaker
  8: [1],             // Juggernaut
  9: [4, 5],             // Mirana
  10: [1],             // Morphling
  11: [2, 1],             // Shadow Fiend
  12: [1],             // Phantom Lancer
  13: [2],             // Puck
  14: [4, 5, 3],             // Pudge
  15: [3, 2],             // Razor
  16: [3, 2],             // Sand King
  17: [2],             // Storm Spirit
  18: [1],             // Sven
  19: [3, 1, 2],             // Tiny
  20: [5, 4],             // Vengeful Spirit
  21: [4, 2, 5],             // Windranger
  22: [4, 2, 5],             // Zeus
  23: [3, 2],             // Kunkka
  25: [2, 4],             // Lina
  26: [5, 4],             // Lion
  27: [5, 4],             // Shadow Shaman
  28: [3],             // Slardar
  29: [3],             // Tidehunter
  30: [5, 4],             // Witch Doctor
  31: [5, 4],             // Lich
  32: [1, 2],             // Riki
  33: [4, 5, 3],             // Enigma
  34: [2],             // Tinker
  35: [2, 1],             // Sniper
  36: [2, 3],             // Necrophos
  37: [5, 4],             // Warlock
  38: [3, 2],             // Beastmaster
  39: [2],             // Queen of Pain
  40: [4, 5],             // Venomancer
  41: [1],             // Faceless Void
  42: [3, 1],             // Wraith King
  43: [2, 3],             // Death Prophet
  44: [1],             // Phantom Assassin
  45: [4, 5],             // Pugna
  46: [1, 2],             // Templar Assassin
  47: [2, 3],             // Viper
  48: [1],             // Luna
  49: [3, 2],             // Dragon Knight
  50: [5, 4],             // Dazzle
  51: [4, 3, 5],             // Clockwerk
  52: [2, 4],             // Leshrac
  53: [4, 2, 5, 1],             // Nature's Prophet
  54: [1],             // Lifestealer
  55: [3, 4],             // Dark Seer
  56: [2, 1],             // Clinkz
  57: [3],             // Omniknight
  58: [4, 5],             // Enchantress
  59: [2, 3],             // Huskar
  60: [3],             // Night Stalker
  61: [2],             // Broodmother
  62: [4, 5],             // Bounty Hunter
  63: [1, 4, 2],             // Weaver
  64: [5, 4],             // Jakiro
  65: [2, 3, 4],             // Batrider
  66: [5, 4],             // Chen
  67: [1],             // Spectre
  68: [5, 4],             // Ancient Apparition
  69: [3],             // Doom
  70: [1],             // Ursa
  71: [4, 5, 3],             // Spirit Breaker
  72: [4, 1, 5],             // Gyrocopter
  73: [1, 3, 2],             // Alchemist
  74: [2, 4],             // Invoker
  75: [4, 5, 2],             // Silencer
  76: [2],             // Outworld Destroyer
  77: [3],             // Lycan
  78: [3],             // Brewmaster
  79: [5, 4],             // Shadow Demon
  80: [2, 1, 3],             // Lone Druid
  81: [3, 1],             // Chaos Knight
  82: [2],             // Meepo
  83: [5, 4],             // Treant Protector
  84: [4, 5, 3],             // Ogre Magi
  85: [4, 3, 5],             // Undying
  86: [4, 5, 2],             // Rubick
  87: [5, 4],             // Disruptor
  88: [4, 5],             // Nyx Assassin
  89: [1],             // Naga Siren
  90: [2, 4, 5],             // Keeper of the Light
  91: [5, 4],             // Io
  92: [3, 2],             // Visage
  93: [1],             // Slark
  94: [1, 2],             // Medusa
  95: [1],             // Troll Warlord
  96: [3],             // Centaur Warrunner
  97: [3, 2, 4],             // Magnus
  98: [3],             // Timbersaw
  99: [3],             // Bristleback
  100: [4, 5, 3],            // Tusk
  101: [4, 5],            // Skywrath Mage
  102: [3],            // Abaddon
  103: [3, 4],            // Elder Titan
  104: [3],            // Legion Commander
  105: [4, 5],            // Techies
  106: [2],            // Ember Spirit
  107: [4, 2, 5, 3],            // Earth Spirit
  108: [3],            // Underlord
  109: [1],            // Terrorblade
  110: [4, 5, 2],            // Phoenix
  111: [5, 4],            // Oracle
  112: [5, 4],            // Winter Wyvern
  113: [2],            // Arc Warden
  114: [1, 2],            // Monkey King
  119: [5, 4],            // Dark Willow
  120: [2, 3],            // Pangolier
  121: [5, 4],            // Grimstroke
  123: [4, 5],            // Hoodwink
  126: [2, 1],            // Void Spirit
  128: [4, 5, 2],            // Snapfire
  129: [3],            // Mars
  131: [5, 4],            // Ring Master
  135: [3],            // Dawnbreaker
  136: [2, 3],            // Marci
  137: [3, 2],            // Primal Beast
  138: [1, 2],            // Muerta
  145: [1, 2],            // Kez
  150: [4, 5, 2],            // Bex & Bogg
  155: [3, 4, 5],            // Largo
};

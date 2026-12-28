// Mirrors backend/src/types.ts. Kept in sync manually.

export interface Hero {
  id: number;
  name: string;
  shortName: string;
  localizedName: string;
  primaryAttr: "agi" | "str" | "int" | "all";
  attackType: "Melee" | "Ranged";
  roles: string[];
  iconUrl: string;
  positions: number[];
}

export interface ScoreFactors {
  lane: boolean;
  scale: boolean;
  impact: boolean;
  counter: boolean;
  synergy: boolean;
  winRate: boolean;
}

export interface DraftState {
  allyPicks: number[];
  enemyPicks: number[];
  bans: number[];
  yourRole: number;
  round: 1 | 2 | 3;
  yourSide: "radiant" | "dire";
  poolOnly?: boolean;
  factors?: ScoreFactors;
}

// How this pick stands against the core still hidden, by the chance of each hero.
export interface Outlook {
  role: number;
  good: number;
  bad: number;
  worst: PairPoints[];
}

export interface RecommendationBreakdown {
  laneScore: number | null;
  scaleScore: number | null;
  impactScore: number | null;
}

export interface ScorePoints {
  hero: number;
  counter: number;
  team: number;
  lane: number;
  scale: number;
  impact: number;
  // Position 3 only: what the team would lack as a tank or initiator.
  fit: number;
  offRole: number;
}

export interface PairPoints {
  heroId: number;
  points: number;
}

export interface RoleScore {
  role: number;
  totalScore: number;
  winRate: number | null;
  // Net lanes won in 100 against this lane, compared with the usual for the role.
  laneNet: number | null;
  // What the team would still lack with this hero on the offlane.
  needs: Array<"tank" | "tank besides the carry" | "initiator">;
  points: ScorePoints;
  breakdown: RecommendationBreakdown;
}

export interface Recommendation {
  heroId: number;
  totalScore: number;
  winRate: number | null;
  // Net lanes won in 100 against this lane, compared with the usual for the role.
  laneNet: number | null;
  // What the team would still lack with this hero on the offlane.
  needs: Array<"tank" | "tank besides the carry" | "initiator">;
  points: ScorePoints;
  breakdown: RecommendationBreakdown;
  suggestedPosition: number;
  matchups: PairPoints[];
  outlook: Outlook | null;
  risks: PairPoints[];
  roleScores?: RoleScore[];
  reasoning?: string;
}

export interface PlayerProfile {
  name: string;
  friendId?: string;
  mmr?: number;
  rankBracket:
    | "herald"
    | "guardian"
    | "crusader"
    | "archon"
    | "legend"
    | "ancient"
    | "divine"
    | "immortal";
  preferredRoles: number[];
  heroComfort: Record<
    number,
    {
      comfortLevel: 1 | 2 | 3 | 4 | 5;
      estimatedWinRate?: number;
      gamesPlayed?: number;
      notes?: string;
    }
  >;
  lastUpdated: string;
}

export interface ScreenshotImportResult {
  matched: Array<{
    heroId: number;
    heroName: string;
    gamesPlayed: number;
    wins?: number;
    winRate?: number;
    suggestedComfort: 1 | 2 | 3 | 4 | 5;
  }>;
  unmatched: Array<{
    rawName: string;
    gamesPlayed: number;
    winRate?: number;
  }>;
  rawText?: string;
}

export interface LikelyEnemy {
  heroId: number;
  role: number;
  chance: number;
  shown: boolean;
}

export interface NamedKey {
  key: string;
  label: string;
}

export interface CoachAnswer extends NamedKey {
  against: Array<{ heroId: number; rate?: number; usual?: number }>;
}

export interface CoachAdvice {
  ready: boolean;
  games: number;
  source: "patch" | "older" | "yours" | "ranked" | "high" | null;
  // The role this build is from, when the hero is hardly played in the one asked for.
  fromRole: number | null;
  start: NamedKey[];
  afterRunes: NamedKey[];
  startSource: CoachAdvice["source"];
  startRole: number | null;
  record: {
    share: number;
    rank: { games: number; rate: number } | null;
    high: { games: number; rate: number } | null;
    pro: { games: number; wins: number } | null;
  };
  early: Array<NamedKey & { minute: number; copies: number }>;
  // `minute` is null once the draft adds an item ahead of it.
  core: Array<
    NamedKey & {
      minute: number | null;
      added: boolean;
      // `via` names the part these enemies call for, when the item is built from it.
      against: Array<CoachAnswer["against"][number] & { via?: string }>;
    }
  >;
  consider: CoachAnswer[];
  skills: NamedKey[];
  answers: CoachAnswer[];
}

export interface DraftItems {
  ready: boolean;
  answers: CoachAnswer[];
  start: CoachAnswer[];
  quiet: Array<{ heroId: number; games: number; enough: boolean }>;
}

export interface BanSuggestion {
  heroId: number;
  chance: number;
  harm: number;
  hurts: PairPoints[];
}

export type SlotKind = "ally" | "enemy" | "ban";

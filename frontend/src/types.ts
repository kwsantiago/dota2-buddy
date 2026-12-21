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
  meta: boolean;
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

export interface RecommendationBreakdown {
  laneScore: number | null;
  scaleScore: number | null;
  impactScore: number | null;
  counterScore: number;
  synergyScore: number;
  metaScore: number;
}

export interface RoleScore {
  role: number;
  totalScore: number;
  winRate: number | null;
  breakdown: RecommendationBreakdown;
}

export interface Recommendation {
  heroId: number;
  totalScore: number;
  winRate: number | null;
  breakdown: RecommendationBreakdown;
  suggestedPosition: number;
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

export interface ItemAdvice {
  heroId: number;
  sampleMatches: number;
  fetchedAt: string | null;
  stale: boolean;
  pending: boolean;
  positionNote: string;
  skills: Array<{ name: string; icon: string; levels: number[]; games: number[] }>;
  standardBuild: {
    matches: number;
    wins: number;
    items: Array<{ itemId: number; name: string; label: string }>;
  } | null;
  options: Array<{
    itemId: number;
    name: string;
    label: string;
    score: number;
    evidence: Array<{
      heroId: number;
      relation: "enemy" | "ally";
      withGames: number;
      withoutGames: number;
      withWinRate: number;
      withoutWinRate: number;
    }>;
  }>;
}

export type SlotKind = "ally" | "enemy" | "ban";

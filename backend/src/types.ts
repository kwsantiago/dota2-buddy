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

export type MatchupTable = Record<
  number,
  Record<number, { gamesPlayed: number; wins: number; winRate: number }>
>;

export type HeroMetaTable = Record<
  number,
  {
    pickRate: number;
    winRate: number;
    proPickRate?: number;
    proWinRate?: number;
  }
>;

export interface ScoreFactors {
  lane: boolean;
  scale: boolean;
  impact: boolean;
  counter: boolean;
  synergy: boolean;
  winRate: boolean;
}

export const DEFAULT_FACTORS: ScoreFactors = {
  lane: true,
  scale: true,
  impact: true,
  counter: true,
  synergy: true,
  winRate: true,
};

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

// Win chance points each part adds to an even game.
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

export const RANK_BRACKETS = [
  "herald",
  "guardian",
  "crusader",
  "archon",
  "legend",
  "ancient",
  "divine",
  "immortal",
] as const;

export type RankBracket = (typeof RANK_BRACKETS)[number];

export interface PlayerProfile {
  name: string;
  friendId?: string;
  mmr?: number;
  rankBracket: RankBracket;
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

export interface ServerToClientMessage {
  type:
    | "draft-state"
    | "recommendations"
    | "heroes"
    | "profile"
    | "data-status"
    | "error";
  payload: unknown;
}

export interface ClientToServerMessage {
  type:
    | "set-draft"
    | "request-recommendations"
    | "save-profile"
    | "reset-draft";
  payload: unknown;
}

import type { CoachData, HeroBuild } from "./coach.js";

export type RankedBuilds = Record<string, HeroBuild>;

const ROLES = [1, 2, 3, 4, 5];
const FULL_CORE = 3;
const FULL_SKILLS = 10;
const FULL_START = 3;

export interface ChosenBuild extends HeroBuild {
  // Set when the hero is hardly played here and this is the build from its main role.
  fromRole?: number;
  // The starting items are from ranked games while the rest is not.
  startAtRank: boolean;
}

function whole(build: HeroBuild | undefined): boolean {
  return build != null && build.core.length >= FULL_CORE && build.skills.length >= FULL_SKILLS;
}

function inRole(
  key: string,
  own: Record<string, HeroBuild>,
  league: CoachData["builds"],
  ranked: RankedBuilds
): HeroBuild | null {
  if (own[key]) return own[key];
  if (league[key]?.source === "patch" && whole(league[key])) return league[key];
  return ranked[key] ?? league[key] ?? null;
}

// Your guide, then league games on this patch, then ranked games at your rank, then
// the hero's main role. Every hero ends up with a build in every role.
export function chooseBuild(
  heroId: number,
  role: number,
  own: Record<string, HeroBuild>,
  league: CoachData["builds"],
  ranked: RankedBuilds
): ChosenBuild | null {
  const keys = ROLES.map((at) => `${heroId}-${at}`);
  const byGames = ROLES.filter((at) => ranked[`${heroId}-${at}`] ?? league[`${heroId}-${at}`]).sort(
    (a, b) => (ranked[`${heroId}-${b}`]?.games ?? 0) - (ranked[`${heroId}-${a}`]?.games ?? 0)
  );
  const here = inRole(`${heroId}-${role}`, own, league, ranked);
  const at = here ? role : byGames[0];
  const build = here ?? (at ? inRole(`${heroId}-${at}`, own, league, ranked) : null);
  if (!build) return null;
  let chosen: ChosenBuild = { ...build, startAtRank: false, ...(here ? {} : { fromRole: at }) };

  if (build.source !== "yours") {
    // Starting items follow the lane, so ranked games at your level come first.
    const full = (start: string[] | undefined) => (start?.length ?? 0) >= FULL_START;
    const atRank = [at, ...byGames]
      .map((from) => ranked[`${heroId}-${from}`]?.start)
      .filter(full);
    const start = full(ranked[`${heroId}-${at}`]?.start) || !full(build.start) ? atRank[0] : undefined;
    if (start) chosen = { ...chosen, start, startAtRank: build.source !== "ranked" };
  }
  if (chosen.skills.length < FULL_SKILLS) {
    // Two skills can share one id in the ranked counts, which leaves the order short.
    const known = keys
      .map((key) => league[key])
      .filter((build) => build?.skills.length >= FULL_SKILLS)
      .sort((a, b) => b.games - a.games)[0];
    if (known) chosen = { ...chosen, skills: known.skills };
  }
  return chosen;
}

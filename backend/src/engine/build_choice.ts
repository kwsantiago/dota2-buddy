import type { CoachData, HeroBuild } from "./coach.js";
import { OFFLANE, OFFLANE_SKIPS } from "./opponents.js";

export type RankedBuilds = Record<string, HeroBuild>;

const ROLES = [1, 2, 3, 4, 5];
const FULL_CORE = 3;
const FULL_SKILLS = 10;
const FULL_START = 3;

export interface ChosenBuild extends HeroBuild {
  // Set when the hero is hardly played here and this is the build from its main role.
  fromRole?: number;
  // Where the starting items are from, when that is not where the rest is from.
  startSource?: HeroBuild["source"];
  // Set when only the starting items are borrowed from another role.
  startRole?: number;
}

// A start made for another role was never checked for the offlane.
function offlaneStart(start: string[]): string[] {
  return start.filter((key) => !OFFLANE_SKIPS.has(key));
}

function whole(build: HeroBuild | undefined): boolean {
  return build != null && build.core.length >= FULL_CORE && build.skills.length >= FULL_SKILLS;
}

export interface BuildSources {
  own: Record<string, HeroBuild>;
  league: CoachData["builds"];
  high: RankedBuilds;
  ranked: RankedBuilds;
}

function inRole(key: string, { own, league, high, ranked }: BuildSources): HeroBuild | null {
  if (own[key]) return own[key];
  if (league[key]?.source === "patch" && whole(league[key])) return league[key];
  if (whole(high[key])) return high[key];
  return ranked[key] ?? league[key] ?? null;
}

// Your guide, then league games on this patch, then Divine and Immortal, then your
// rank, then the hero's main role. Every hero ends up with a build in every role.
export function chooseBuild(heroId: number, role: number, sources: BuildSources): ChosenBuild | null {
  const { league, high, ranked } = sources;
  const key = (at: number) => `${heroId}-${at}`;
  // League counts only stand in when no ranked ones were fetched.
  const fetched = ROLES.some((at) => ranked[key(at)]);
  const games = (at: number) => (fetched ? ranked : league)[key(at)]?.games ?? 0;
  const byGames = ROLES.filter((at) => ranked[key(at)] ?? league[key(at)]).sort(
    (a, b) => games(b) - games(a)
  );
  const here = inRole(key(role), sources);
  const at = here ? role : byGames[0];
  const build = here ?? (at ? inRole(key(at), sources) : null);
  if (!build) return null;
  let chosen: ChosenBuild = { ...build, ...(here ? {} : { fromRole: at }) };

  if (build.source !== "yours") {
    const start = [at, ...byGames]
      .flatMap((from) =>
        [
          ...(league[key(from)]?.source === "patch" ? [league[key(from)]] : []),
          high[key(from)],
          ranked[key(from)],
        ].flatMap((found) =>
          found
            ? [{ ...found, start: role === OFFLANE && from !== OFFLANE ? offlaneStart(found.start) : found.start, from }]
            : []
        )
      )
      .find((found) => found.start.length >= FULL_START);
    if (start) {
      chosen = {
        ...chosen,
        start: start.start,
        afterRunes: start.afterRunes ?? [],
        ...(start.source !== build.source ? { startSource: start.source } : {}),
        ...(start.from !== at ? { startRole: start.from } : {}),
      };
    }
  }
  // League logs are read for the big items only.
  chosen.early ??= (high[key(at)] ?? ranked[key(at)])?.early ?? [];

  if (chosen.skills.length < FULL_SKILLS) {
    // Two skills can share one id in the ranked counts, which leaves the order short.
    const known = ROLES.map((from) => league[key(from)])
      .filter((from) => from?.skills.length >= FULL_SKILLS)
      .sort((a, b) => b.games - a.games)[0];
    if (known) chosen = { ...chosen, skills: known.skills };
  }
  return chosen;
}

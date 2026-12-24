// Fewer drafts than this leaves most pairs under the sample floor, which happens in
// the first days of a patch.
export const MIN_DRAFTS = 200_000;
const MIN_RETAINED_SHARE = 0.8;

// Why a fetch should not replace what is on disk, or null when it is fine.
export function refuseDrafts(next: { heroes: number; games: number }, heroesOnDisk: number): string | null {
  if (next.games < MIN_DRAFTS) {
    return `only ${next.games} drafts came back, and it takes ${MIN_DRAFTS} for steady matchups. If the patch is new, try again in a few days.`;
  }
  if (next.heroes < heroesOnDisk * MIN_RETAINED_SHARE) {
    return `the saved data holds ${heroesOnDisk} heroes and this run found ${next.heroes}.`;
  }
  return null;
}

// A long game is one still going at 35 minutes. The short games ended after
// minute 15 and before then. A hero scales when the long game is not worse by
// more than a point, or is still won at least half the time.
export const SCALE_HOLD = 0.01;
const LONG_GAME = 0.5;

export interface ScaleSample {
  earlyWins: number;
  earlyGames: number;
  lateWins: number;
  lateGames: number;
}

function rankScore(value: number, values: number[]): number {
  const below = values.filter((other) => other < value).length;
  const tied = values.filter((other) => other === value).length;
  return Math.round(((below + tied / 2) / values.length) * 100);
}

export function scaleScores(samples: Array<ScaleSample | null>): Array<number | null> {
  const view = samples.map((sample) => {
    if (!sample || sample.earlyGames <= 0 || sample.lateGames <= 0) return null;
    const earlyWr = sample.earlyWins / sample.earlyGames;
    const lateWr = sample.lateWins / sample.lateGames;
    const delta = lateWr - earlyWr;
    return { delta, pass: delta >= -SCALE_HOLD || lateWr >= LONG_GAME };
  });
  const passerDeltas = view.flatMap((row) => (row?.pass ? [row.delta] : []));
  const failerDeltas = view.flatMap((row) => (row && !row.pass ? [row.delta] : []));
  return view.map((row) => {
    if (!row) return null;
    if (row.pass) return 50 + Math.round(rankScore(row.delta, passerDeltas) / 2);
    return Math.min(49, Math.round(rankScore(row.delta, failerDeltas) * 0.49));
  });
}

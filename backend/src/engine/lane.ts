// Net worth at 10 minutes. A hero within one wave of the middle of the role
// still lanes. One wave is 220 gold. A bigger hole scores under 50.
export const LANE_HOLD = 220;

function rankScore(value: number, values: number[]): number {
  const below = values.filter((other) => other < value).length;
  const tied = values.filter((other) => other === value).length;
  return Math.round(((below + tied / 2) / values.length) * 100);
}

export function laneScores(values: number[]): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)];
  const gaps = values.map((value) => value - mid);
  const passers = gaps.filter((gap) => gap >= -LANE_HOLD);
  const failers = gaps.filter((gap) => gap < -LANE_HOLD);
  return gaps.map((gap) => {
    if (gap >= -LANE_HOLD) return 50 + Math.round(rankScore(gap, passers) / 2);
    return Math.min(49, Math.round(rankScore(gap, failers) * 0.49));
  });
}

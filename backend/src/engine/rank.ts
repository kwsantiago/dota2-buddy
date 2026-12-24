// Percentile of a value among its peers, ties in the middle.
export function rankScore(value: number, values: number[]): number {
  const below = values.filter((other) => other < value).length;
  const tied = values.filter((other) => other === value).length;
  return Math.round(((below + tied / 2) / values.length) * 100);
}

// Lane results against each opponent, from games at Crusader and Archon.

export interface LaneRow {
  heroId: number;
  role: number;
  otherId: number;
  games: number;
  // A stomp is counted once, as a win or a loss.
  wins: number;
  losses: number;
}

// Net lanes won per 100: +20 means it wins 20 more lanes in 100 than it loses.
export interface LaneRecord {
  net: number;
  versus: Record<number, number>;
}

export interface RoleLanes {
  // What the average game in this role gets, so 0 is not "even" but "usual".
  usual: number;
  heroes: Record<number, LaneRecord>;
}

export type LaneTable = Record<number, RoleLanes>;

const MIN_LANES = 200;
// Pairs differ by about 12 net lanes in 100 and one lane is a coin flip, so this
// many games is where a pair's own result is worth as much as the hero's average.
const PAIR_PRIOR_LANES = 50;

export function laneTable(rows: LaneRow[]): LaneTable {
  const groups = new Map<string, LaneRow[]>();
  for (const row of rows) {
    if (!(row.games > 0) || row.wins < 0 || row.losses < 0 || row.wins + row.losses > row.games) {
      continue;
    }
    const key = `${row.role}-${row.heroId}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const out: LaneTable = {};
  const totals: Record<number, { games: number; net: number }> = {};
  for (const list of groups.values()) {
    const games = list.reduce((sum, row) => sum + row.games, 0);
    if (games < MIN_LANES) continue;
    const net = (100 * list.reduce((sum, row) => sum + row.wins - row.losses, 0)) / games;
    const { role, heroId } = list[0];
    const total = (totals[role] ??= { games: 0, net: 0 });
    total.games += games;
    total.net += net * games;
    (out[role] ??= { usual: 0, heroes: {} }).heroes[heroId] = {
      net: round1(net),
      versus: Object.fromEntries(
        list.map((row) => [
          row.otherId,
          round1(
            (100 * (row.wins - row.losses) + net * PAIR_PRIOR_LANES) /
              (row.games + PAIR_PRIOR_LANES)
          ),
        ])
      ),
    };
  }
  for (const [role, total] of Object.entries(totals)) {
    out[Number(role)].usual = round1(total.net / total.games);
  }
  return out;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

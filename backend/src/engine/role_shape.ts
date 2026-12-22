import type { HeroShape } from "../data/hero_shape.js";
import { laneScores } from "./lane.js";
import { scaleScores, type ScaleSample } from "./scale.js";

const MIN_GAMES = 100;

export interface RoleSample {
  heroId: number;
  role: number;
  networth: number;
  laneGames: number;
  scale: ScaleSample | null;
  tower: number;
  heroDamage: number;
  disable: number;
  stun: number;
  lateGames: number;
}

function rankScore(value: number, values: number[]): number {
  const below = values.filter((other) => other < value).length;
  const tied = values.filter((other) => other === value).length;
  return Math.round(((below + tied / 2) / values.length) * 100);
}

// Lane, scale, and impact for each role, from games played in that role.
export function shapesByRole(samples: RoleSample[]): Record<number, Record<number, HeroShape>> {
  const out: Record<number, Record<number, HeroShape>> = {};
  for (const role of [1, 2, 3, 4, 5]) {
    const group = samples.filter(
      (sample) =>
        sample.role === role &&
        sample.laneGames >= MIN_GAMES &&
        sample.lateGames >= MIN_GAMES &&
        sample.scale != null
    );
    if (group.length === 0) continue;
    const lanes = laneScores(group.map((sample) => sample.networth));
    const scales = scaleScores(group.map((sample) => sample.scale));
    const towers = group.map((sample) => sample.tower);
    const damages = group.map((sample) => sample.heroDamage);
    const disables = group.map((sample) => sample.disable);
    const stuns = group.map((sample) => sample.stun);
    const roleOut: Record<number, HeroShape> = {};
    group.forEach((sample, index) => {
      const scale = scales[index];
      if (scale == null) return;
      roleOut[sample.heroId] = {
        lane: lanes[index] ?? 0,
        scale,
        impact: Math.max(
          rankScore(sample.tower, towers),
          rankScore(sample.heroDamage, damages),
          rankScore(sample.disable, disables),
          rankScore(sample.stun, stuns)
        ),
      };
    });
    out[role] = roleOut;
  }
  return out;
}

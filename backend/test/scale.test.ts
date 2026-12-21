import { describe, expect, it } from "vitest";
import { scaleScores, type ScaleSample } from "../src/engine/scale.js";

function sample(earlyWr: number, lateWr: number, games = 1000): ScaleSample {
  return {
    earlyWins: Math.round(earlyWr * games),
    earlyGames: games,
    lateWins: Math.round(lateWr * games),
    lateGames: games,
  };
}

describe("scale", () => {
  const scores = scaleScores([
    sample(0.44, 0.478),
    sample(0.556, 0.547),
    sample(0.402, 0.386),
    sample(0.627, 0.551),
    sample(0.653, 0.448),
    null,
  ]);

  it("passes a hero whose long games win more often", () => {
    expect(scores[0]).toBeGreaterThanOrEqual(50);
  });

  it("passes a hero who dips by under a point and still wins the long game", () => {
    expect(scores[1]).toBeGreaterThanOrEqual(50);
  });

  it("passes a hero who wins fewer long games but still wins at least half", () => {
    expect(scores[3]).toBeGreaterThanOrEqual(50);
  });

  it("fails a hero whose long games are worse and under half", () => {
    expect(scores[2]).toBeLessThan(50);
    expect(scores[4]).toBeLessThan(50);
    expect(scores[4]).toBeLessThan(scores[2]!);
  });

  it("leaves a hero with no sample blank", () => {
    expect(scores[5]).toBeNull();
  });
});

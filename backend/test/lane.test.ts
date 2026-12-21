import { describe, expect, it } from "vitest";
import { laneScores } from "../src/engine/lane.js";

describe("lane", () => {
  const scores = laneScores([3300, 3293, 3120, 2972, 3500]);

  it("passes a hero on the middle and one a few gold behind", () => {
    expect(scores[0]).toBeGreaterThanOrEqual(50);
    expect(scores[1]).toBeGreaterThanOrEqual(50);
  });

  it("passes a hero about one wave behind", () => {
    expect(scores[2]).toBeGreaterThanOrEqual(50);
  });

  it("fails a hero more than a wave behind", () => {
    expect(scores[3]).toBeLessThan(50);
  });

  it("ranks a hero ahead of the middle above one on it", () => {
    expect(scores[4]).toBeGreaterThan(scores[0]!);
  });
});

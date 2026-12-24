import { describe, expect, it } from "vitest";
import { MIN_DRAFTS, refuseDrafts } from "../src/data/guard.js";
import { parseExplainRequest, parseItemRequest } from "../src/lib/validate.js";

describe("replacing saved drafts", () => {
  it("accepts a full run and a first run", () => {
    expect(refuseDrafts({ heroes: 128, games: MIN_DRAFTS }, 128)).toBeNull();
    expect(refuseDrafts({ heroes: 128, games: MIN_DRAFTS }, 0)).toBeNull();
  });

  it("keeps the old data after a new patch or a broken run", () => {
    expect(refuseDrafts({ heroes: 128, games: 5000 }, 128)).toMatch(/patch is new/);
    expect(refuseDrafts({ heroes: 60, games: MIN_DRAFTS }, 128)).toMatch(/found 60/);
  });
});

describe("request parsing", () => {
  it("carries bans and buttons into an explanation", () => {
    const parsed = parseExplainRequest({ heroId: 42, yourRole: 3, bans: [12], factors: { winRate: true } });
    expect(parsed.ok && parsed.value.bans).toEqual([12]);
    expect(parsed.ok && parsed.value.factors.winRate).toBe(true);
    expect(parseExplainRequest({ heroId: 42, yourRole: 3, bans: ["x"] }).ok).toBe(false);
  });

  it("rejects a build request without a real role", () => {
    expect(parseItemRequest({ heroId: 42, role: 3 }).ok).toBe(true);
    expect(parseItemRequest({ heroId: 42, role: 0 }).ok).toBe(false);
  });
});

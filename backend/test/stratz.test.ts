import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { roleGames } from "../src/data/hero_shape.js";
import { DATA_DIR, getHeroes } from "../src/data/loader.js";
import { readRoleGames, statsWeek } from "../src/data/stratz.js";

const at = (iso: string) => Date.parse(iso) / 1000;

describe("the week the ranked stats are from", () => {
  it("is the last full one, on the first and the last day of a week", () => {
    const patch = at("2026-11-18T21:28:07Z");
    expect(statsWeek(at("2026-12-24T00:00:01Z"), patch)).toBe(at("2026-12-17T00:00:00Z"));
    expect(statsWeek(at("2026-12-30T23:59:59Z"), patch)).toBe(at("2026-12-17T00:00:00Z"));
  });

  it("is the week so far when the last one is from before the patch", () => {
    expect(statsWeek(at("2026-12-26T00:00:00Z"), at("2026-12-20T00:00:00Z"))).toBeNull();
  });
});

describe("how often each hero is played", () => {
  const row = (week: number, heroId: number, matchCount: number) => ({ week, heroId, matchCount });
  const all = (rows: unknown[]) => Object.fromEntries([1, 2, 3, 4, 5].map((role) => [`p${role}`, rows]));

  it("counts only the week asked for, or the newest when there is none", () => {
    const stats = all([row(200, 1, 11_000), row(100, 1, 20_000), row(100, 2, 5_000), row(100, 3, 0)]);
    expect(readRoleGames(stats, 100)[2]).toEqual({ 1: 20_000, 2: 5_000 });
    expect(readRoleGames(stats, null)[2]).toEqual({ 1: 11_000 });
  });

  it("refuses a thin or empty week", () => {
    expect(() => readRoleGames(all([row(100, 1, 9_999)]), 100)).toThrow(/only 9999/);
    expect(() => readRoleGames(all([]), null)).toThrow(/only 0/);
  });

  it("covers every hero, from the Archon counts in the file", () => {
    const games = roleGames();
    const missing = getHeroes().filter((hero) => ![1, 2, 3, 4, 5].some((role) => games[role]?.[hero.id]));
    expect(missing.map((hero) => hero.localizedName)).toEqual([]);
    const file = JSON.parse(readFileSync(`${DATA_DIR}/hero_shape.json`, "utf-8"));
    expect(games).toEqual(file.roleGames);
  });
});

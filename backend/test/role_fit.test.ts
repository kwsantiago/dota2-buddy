import { describe, expect, it } from "vitest";
import { getHeroes } from "../src/data/loader.js";
import { NO_FIT, fillsRole, roleFit, teamFor } from "../src/engine/role_fit.js";

const heroes = getHeroes();
const by = (name: string) => heroes.find((hero) => hero.localizedName === name)!;
const games = (...names: string[]) => Object.fromEntries(names.map((name) => [by(name).id, 1000]));
// Half the carries and mids here could cover the offlane, and no support can.
const prior = {
  1: games("Wraith King", "Anti-Mage"),
  2: games("Dragon Knight", "Zeus"),
  4: games("Mirana"),
  5: games("Crystal Maiden"),
};
const fit = (name: string, allies: string[] = [], role = 3) =>
  roleFit(by(name), role, {}, teamFor(allies.map(by), heroes, prior));

describe("who fills the offlane", () => {
  const rare = (name: string, here: number) =>
    fillsRole(by(name), 3, {
      3: { [by(name).id]: here, [by("Axe").id]: 100000 - here },
      1: { [by(name).id]: 40000 },
    });

  it("takes a tank who starts fights, even when it is mostly a carry", () => {
    expect(rare("Faceless Void", 220)).toBe(true);
    expect(rare("Faceless Void", 50)).toBe(false);
  });

  it("does not take a carry who only tanks", () => {
    expect(rare("Spectre", 220)).toBe(false);
  });
});

describe("offlane fit", () => {
  it("asks nothing of a tank who starts fights", () => {
    for (const name of ["Axe", "Wraith King", "Tidehunter", "Mars", "Legion Commander"]) {
      expect(fit(name), name).toEqual({ points: 0, needs: [] });
    }
  });

  it("counts Blink or Harpoon as a way to start fights", () => {
    const omni = by("Omniknight");
    const team = teamFor([], heroes, prior);
    expect(roleFit(omni, 3, {}, team).needs).toEqual(["initiator"]);
    expect(roleFit(omni, 3, { [omni.id]: { harpoon: 0.88 } }, team).points).toBe(0);
    expect(roleFit(omni, 3, { [omni.id]: { blink: 0.1 } }, team).points).toBeLessThan(0);
  });

  it("lets Vengeful Spirit and Phoenix play it once an ally is the tank", () => {
    for (const name of ["Vengeful Spirit", "Phoenix"]) {
      expect(fit(name).needs, name).toEqual(["tank"]);
      expect(fit(name, ["Dragon Knight"]).points, name).toBeCloseTo(0, 1);
    }
  });

  it("costs more as the chance of a later tank runs out", () => {
    const none = fit("Phoenix").points;
    const some = fit("Phoenix", ["Anti-Mage"]).points;
    const last = fit("Phoenix", ["Anti-Mage", "Zeus", "Mirana", "Crystal Maiden"]).points;
    expect(none).toBeLessThan(0);
    expect(some).toBeLessThan(none);
    expect(last).toBeLessThan(some);
    expect(last).toBeCloseTo(-2.5, 1);
  });

  it("does not call a support an initiator for buying Blink", () => {
    const rubick = by("Rubick");
    const team = teamFor([], heroes, prior);
    expect(roleFit(rubick, 3, { [rubick.id]: { blink: 0.9 } }, team).points).toBe(NO_FIT);
  });

  it("takes a hero pros play there, and charges for both gaps", () => {
    const dp = by("Death Prophet");
    const at = (allies: string[], games: number) =>
      roleFit(dp, 3, {}, teamFor(allies.map(by), heroes, prior), games);
    expect(at([], 4).points).toBe(NO_FIT);
    expect(at([], 14).needs).toEqual(["tank", "initiator"]);
    expect(at([], 14).points).toBeLessThan(fit("Phoenix").points);
    expect(at(["Dragon Knight"], 14).points).toBeCloseTo(0, 1);
  });

  it("counts an unseen teammate who brings only the missing one", () => {
    const tanky = { ...prior, 2: games("Spectre") };
    const team = teamFor([], heroes, tanky);
    expect(team.uncovered.tank).toBeLessThan(0.05);
    expect(team.uncovered.initiator).toBeGreaterThan(0.4);
    expect(roleFit(by("Phoenix"), 3, {}, team).points).toBeGreaterThan(-0.2);
  });

  it("does not count a tank who is the carry", () => {
    const farming = { ...prior, 1: games("Spectre", "Drow Ranger") };
    const at = (allies: string[], name = "Enigma") =>
      roleFit(by(name), 3, {}, teamFor(allies.map(by), heroes, farming));
    const full = at(["Spectre", "Zeus", "Mirana", "Crystal Maiden"]);
    expect(full.points).toBeCloseTo(-2.5, 1);
    expect(full.needs).toEqual(["tank besides the carry"]);
    expect(at(["Drow Ranger", "Zeus", "Mirana", "Crystal Maiden"]).needs).toEqual(["tank"]);
    expect(at(["Spectre", "Dragon Knight"])).toEqual({ points: expect.closeTo(0, 1), needs: [] });
    expect(at(["Spectre", "Zeus"], "Axe")).toEqual({ points: 0, needs: [] });
  });

  it("does not expect the tank to come from an unseen carry", () => {
    const only = { ...prior, 1: games("Spectre"), 2: games("Zeus") };
    expect(teamFor([], heroes, only).uncovered.tank).toBe(1);
  });

  it("scales the cost by the chance that the tank is the carry", () => {
    const flex = { ...prior, 1: games("Spectre", "Drow Ranger"), 2: games("Spectre", "Drow Ranger") };
    const { points } = roleFit(by("Enigma"), 3, {}, teamFor(["Spectre", "Drow Ranger", "Mirana", "Crystal Maiden"].map(by), heroes, flex));
    expect(points).toBeCloseTo(-1.25, 1);
  });

  it("does not take Visage for a tank, but lets him play it", () => {
    expect(fit("Visage").needs).toEqual(["tank", "initiator"]);
    expect(fit("Visage").points).toBeLessThan(fit("Phoenix").points);
    expect(fit("Visage").points).toBeGreaterThan(NO_FIT);
    expect(fit("Visage", ["Dragon Knight"]).points).toBeCloseTo(0, 1);
    const flex = { ...prior, 2: games("Visage", "Dragon Knight") };
    const team = (ally: string) => teamFor([by(ally)], heroes, flex);
    expect(roleFit(by("Enigma"), 3, {}, team("Visage")).needs).toEqual(["tank"]);
    expect(roleFit(by("Enigma"), 3, {}, team("Dragon Knight")).needs).toEqual([]);
  });

  it("does not take Bex & Bogg for a tank, but they still start fights", () => {
    expect(fit("Bex & Bogg").needs).toEqual(["tank"]);
    expect(fit("Bex & Bogg").points).toBe(fit("Enigma").points);
    expect(fit("Bex & Bogg", ["Dragon Knight"]).points).toBeCloseTo(0, 1);
  });

  it("keeps out heroes who bring neither, and only on the offlane", () => {
    for (const name of ["Sniper", "Weaver", "Riki", "Slark"]) {
      expect(fit(name, ["Dragon Knight"]).points, name).toBe(NO_FIT);
      expect(fit(name, [], 1).points, name).toBe(0);
    }
  });
});

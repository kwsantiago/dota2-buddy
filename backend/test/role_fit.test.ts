import { describe, expect, it } from "vitest";
import { getHeroes } from "../src/data/loader.js";
import { HALF_FIT, NO_FIT, roleFit } from "../src/engine/role_fit.js";

const by = (name: string) => getHeroes().find((hero) => hero.localizedName === name)!;

describe("offlane fit", () => {
  it("takes tanks who start fights from their kit", () => {
    for (const name of ["Axe", "Wraith King", "Tidehunter", "Mars", "Legion Commander"]) {
      expect(roleFit(by(name), 3), name).toBe(0);
    }
  });

  it("takes a tank who starts fights with Blink or Harpoon", () => {
    const omni = by("Omniknight");
    expect(roleFit(omni, 3)).toBe(HALF_FIT);
    expect(roleFit(omni, 3, { [omni.id]: { harpoon: 0.88 } })).toBe(0);
    expect(roleFit(omni, 3, { [omni.id]: { blink: 0.1 } })).toBe(HALF_FIT);
  });

  it("puts heroes who do neither at the bottom, only on the offlane", () => {
    for (const name of ["Sniper", "Weaver", "Riki", "Slark"]) {
      expect(roleFit(by(name), 3), name).toBe(NO_FIT);
      expect(roleFit(by(name), 1), name).toBe(0);
    }
  });
});

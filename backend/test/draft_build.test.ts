import { describe, expect, it } from "vitest";
import { ITEMS } from "../src/data/coach.js";
import { getAnswers, getCoach, getHeroes, getLanes } from "../src/data/loader.js";
import { OWN_ANSWERS, OWN_BUILDS, OWN_SLOTS } from "../src/data/own_builds.js";
import { answersFor, type Answer } from "../src/engine/answers.js";
import { chooseBuild } from "../src/engine/build_choice.js";
import { fitToDraft } from "../src/engine/draft_build.js";

const WK = 42;
const [PA, PL, DROW, LION] = [44, 12, 6, 26];
const guide = { answers: OWN_ANSWERS[WK], slots: OWN_SLOTS[WK] };
const wk = (enemies: number[], stats: Answer[] = []) => {
  const { answers } = answersFor(() => undefined, enemies, new Set(), OWN_ANSWERS[WK]);
  return fitToDraft(OWN_BUILDS[`${WK}-3`].core, [...answers, ...stats], enemies, ITEMS, guide);
};
const keys = (rows: Array<{ key: string }>) => rows.map((row) => row.key);

describe("the written guide against a draft", () => {
  it("leaves the build alone with no enemies", () => {
    expect(wk([]).core.map(({ key, minute }) => [key, minute])).toEqual(
      OWN_BUILDS[`${WK}-3`].core.map(({ key, minute }) => [key, minute])
    );
  });

  it("adds Monkey King Bar after Blink into Phantom Assassin and drops the times behind it", () => {
    const { core } = wk([PA]);
    expect(keys(core)).toEqual(["phase_boots", "radiance", "blink", "monkey_king_bar", "black_king_bar", "assault"]);
    expect(core.map((row) => row.minute)).toEqual([7, 17, 23, null, null, null]);
    expect(core[3].against.map((row) => row.heroId)).toEqual([PA]);
  });

  it("puts Mjollnir before Blink, unless an enemy calls for Blink right away", () => {
    expect(keys(wk([PL, PA]).core).slice(1, 5)).toEqual(["radiance", "mjollnir", "blink", "monkey_king_bar"]);
    expect(keys(wk([PL, PA, DROW]).core).slice(1, 5)).toEqual(["radiance", "blink", "mjollnir", "monkey_king_bar"]);
  });

  it("marks an item already in the build", () => {
    const { core } = wk([LION]);
    expect(core).toHaveLength(5);
    expect(core.find((row) => row.key === "black_king_bar")!.against.map((row) => row.heroId)).toEqual([LION]);
  });
});

describe("items only the league games point to", () => {
  const core = [{ key: "hurricane_pike", share: 1, minute: 20 }];
  const into = (key: string): Answer => ({ key, against: [{ heroId: 7, rate: 0.2, usual: 0.1 }] });

  it("lists them to consider without touching the build", () => {
    const fitted = fitToDraft(core, [into("sphere")], [7], ITEMS, null);
    expect(keys(fitted.core)).toEqual(["hurricane_pike"]);
    expect(fitted.core[0].minute).toBe(20);
    expect(keys(fitted.consider)).toEqual(["sphere"]);
  });

  const staff: Answer = { key: "force_staff", against: [{ heroId: 7, rate: 0.4, usual: 0.1 }] };

  it("marks the item it builds into, and says the numbers are the part's", () => {
    const fitted = fitToDraft(core, [staff], [7], ITEMS, null);
    expect(fitted.consider).toEqual([]);
    expect(fitted.core[0].against).toEqual([{ heroId: 7, rate: 0.4, usual: 0.1, via: "Force Staff" }]);
  });

  it("keeps an item's own numbers over its part's", () => {
    const fitted = fitToDraft(core, [staff, into("hurricane_pike")], [7], ITEMS, null);
    expect(fitted.core[0].against).toEqual([{ heroId: 7, rate: 0.2, usual: 0.1 }]);
  });
});

it("never cuts a guide item for bigger changes in league games", () => {
  const changes = ["a", "b", "c", "d", "e", "f"].map((key) => ({ key, rate: 0.9, usual: 0.1 }));
  const { answers } = answersFor(() => ({ games: 900, changes }), [PA], new Set(keys(changes)), OWN_ANSWERS[WK]);
  expect(answers).toHaveLength(5);
  expect(keys(answers)).toContain("monkey_king_bar");
});

const [coach, lanes, verdicts] = [getCoach(), getLanes(), getAnswers()];

describe.skipIf(!coach || !lanes?.builds || !lanes?.highBuilds || !verdicts)("every draft", () => {
  it("shows every answer on the card for every hero and role, into each enemy and full teams", () => {
    const lost: string[] = [];
    const any = new Set(Object.keys(ITEMS));
    const ids = getHeroes().map((row) => row.id);
    const teams = ids.map((_, i) => [0, 17, 41, 67, 101].map((step) => ids[(i + step) % ids.length]));
    for (const hero of getHeroes()) {
      for (const role of [1, 2, 3, 4, 5]) {
        const build = chooseBuild(hero.id, role, {
          own: OWN_BUILDS, league: coach!.builds, high: lanes!.highBuilds!, ranked: lanes!.builds!,
        })!;
        for (const enemies of [...ids.map((id) => [id]), ...teams]) {
          const { answers } = answersFor((id) => verdicts!.versus[id], enemies, any, OWN_ANSWERS[hero.id], Infinity);
          const own = build.source === "yours"
            ? { answers: OWN_ANSWERS[hero.id] ?? {}, slots: OWN_SLOTS[hero.id] ?? {} }
            : null;
          const fitted = fitToDraft(build.core, answers, enemies, ITEMS, own);
          const say = (what: string) => lost.push(`${hero.id}-${role} into ${enemies}: ${what}`);
          for (const { key, against } of answers) {
            if (fitted.consider.some((row) => row.key === key)) continue;
            for (const { heroId } of against) {
              const shown = fitted.core.some(
                (row) =>
                  (row.key === key || partsOf(row.key).includes(key)) &&
                  row.against.some((a) => a.heroId === heroId)
              );
              if (!shown) say(`${key} for ${heroId}`);
            }
          }
          const kept = keys(fitted.core.filter((row) => !row.added));
          if (kept.join() !== keys(build.core).join()) say("order changed");
          const first = fitted.core.findIndex((row) => row.added);
          if (fitted.core.some((row, i) => (row.minute === null) !== (first >= 0 && i >= first))) say("times");
          const [mjollnir, blink] = ["mjollnir", "blink"].map((key) => keys(fitted.core).indexOf(key));
          const rush = own?.answers.blink?.some((id) => enemies.includes(id)) ?? false;
          if (fitted.core[mjollnir]?.added && mjollnir < blink === rush) say("Mjollnir and Blink");
        }
      }
    }
    expect(lost).toEqual([]);
  }, 60_000);
});

function partsOf(key: string): string[] {
  return (ITEMS[key]?.parts ?? []).flatMap((part) => [part, ...partsOf(part)]);
}

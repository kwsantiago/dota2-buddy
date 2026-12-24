import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { ItemInfo } from "../engine/coach.js";

const require = createRequire(import.meta.url);
const dir = join(dirname(require.resolve("dotaconstants")), "build");
const read = <T>(file: string) => JSON.parse(readFileSync(join(dir, file), "utf-8")) as T;

const BOOTS = new Set(["phase_boots", "power_treads", "arcane_boots", "tranquil_boots"]);
const MIN_FINISHED_COST = 2000;

export const ITEMS: Record<string, ItemInfo> = Object.fromEntries(
  Object.entries(
    read<Record<string, { id?: number; dname?: string; cost?: number | null; components?: string[] | null }>>(
      "items.json"
    )
  )
    .filter(([key, item]) => item.dname && !key.startsWith("recipe"))
    .map(([key, item]) => [
      key,
      {
        id: item.id ?? 0,
        label: item.dname!,
        cost: item.cost ?? 0,
        finished:
          BOOTS.has(key) ||
          key === "blink" ||
          ((item.cost ?? 0) >= MIN_FINISHED_COST && (item.components?.length ?? 0) > 0),
        parts: item.components ?? [],
      },
    ])
);

export const ITEM_BY_ID = new Map(
  Object.entries(ITEMS).map(([key, info]) => [info.id, { key, info }])
);

const ids = read<Record<string, string>>("ability_ids.json");
const abilities = read<Record<string, { dname?: string }>>("abilities.json");

export function isSkill(id: number): boolean {
  const key = ids[id];
  return Boolean(key && !key.startsWith("special_bonus") && abilities[key]?.dname);
}

export function skillInfo(id: number): { key: string; label: string } {
  const key = ids[id] ?? "";
  return { key, label: abilities[key]?.dname ?? key };
}

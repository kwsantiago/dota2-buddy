import type { Answer } from "./answers.js";
import type { HeroBuild, ItemInfo } from "./coach.js";

export interface Slot {
  side: "before" | "after";
  of: string;
}

// A written guide's say on the draft: who each item is for, and where new ones go.
export interface GuideRules {
  answers: Record<string, number[]>;
  slots: Record<string, Slot>;
}

export interface DraftCoreItem {
  key: string;
  // Null once an item was added ahead of it, because the usual time no longer holds.
  minute: number | null;
  added: boolean;
  // `via` names the part these enemies call for, when the item is built from it.
  against: Array<Answer["against"][number] & { via?: string }>;
}

export interface DraftBuild {
  core: DraftCoreItem[];
  // Bought more into these enemies, but not often enough to take a slot.
  consider: Answer[];
}

function builtFrom(key: string, part: string, items: Record<string, ItemInfo>): boolean {
  return (items[key]?.parts ?? []).some((own) => own === part || builtFrom(own, part, items));
}

// Every answer ends up either marked in the core or listed to consider.
export function fitToDraft(
  core: HeroBuild["core"],
  answers: Answer[],
  enemies: number[],
  items: Record<string, ItemInfo>,
  guide: GuideRules | null
): DraftBuild {
  const written = (key: string) => guide?.answers[key]?.some((id) => enemies.includes(id)) ?? false;
  const out: DraftCoreItem[] = core.map(({ key, minute }) => ({ key, minute, added: false, against: [] }));
  const consider: Answer[] = [];
  const adding: Answer[] = [];

  // An item's own numbers come before those of its parts.
  const inCore = (answer: Answer) => out.some((row) => row.key === answer.key);
  for (const answer of [...answers.filter(inCore), ...answers.filter((row) => !inCore(row))]) {
    const own = out.find((row) => row.key === answer.key);
    const holder = own ?? out.find((row) => builtFrom(row.key, answer.key, items));
    if (holder) {
      const known = new Set(holder.against.map((row) => row.heroId));
      const via = own ? {} : { via: items[answer.key].label };
      holder.against = [
        ...holder.against,
        ...answer.against.filter((row) => !known.has(row.heroId)).map((row) => ({ ...row, ...via })),
      ];
    } else if (written(answer.key) && out.some((row) => row.key === guide?.slots[answer.key]?.of)) {
      adding.push(answer);
    } else {
      consider.push(answer);
    }
  }

  // Items for the same place keep the guide's own order.
  const order = Object.keys(guide?.slots ?? {});
  adding.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  // Nothing goes ahead of an item these enemies call for right away.
  const sideOf = ({ side, of }: Slot) => (written(of) ? "after" : side);
  const at = (of: string, side: Slot["side"]): DraftCoreItem[] =>
    adding
      .filter(({ key }) => guide!.slots[key].of === of && sideOf(guide!.slots[key]) === side)
      .map(({ key, against }) => ({ key, minute: null, added: true, against }));
  const placed = out.flatMap((row) => [...at(row.key, "before"), row, ...at(row.key, "after")]);
  const first = placed.findIndex((row) => row.added);
  return {
    core: placed.map((row, i) => (first >= 0 && i > first ? { ...row, minute: null } : row)),
    consider,
  };
}

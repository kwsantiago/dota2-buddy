import { useEffect, useState } from "react";
import type { Hero, ItemAdvice } from "../types";

const ITEM_ICON = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/items";

const saved = new Map<string, ItemAdvice>();

function itemIcon(name: string): string | null {
  return /^[a-z0-9_]+$/.test(name) ? `${ITEM_ICON}/${name}.png` : null;
}

function pct(value: number): string {
  return `${Math.round(value)}%`;
}

export function HeroItems({
  heroId,
  role,
  allies,
  enemies,
  heroById,
}: {
  heroId: number;
  role: number;
  allies: number[];
  enemies: number[];
  heroById: Map<number, Hero>;
}) {
  const draftKey = `${heroId}|${role}|${allies.filter((id) => id !== heroId).join(",")}|${enemies.join(",")}`;
  const [advice, setAdvice] = useState<ItemAdvice | null>(() => saved.get(draftKey) ?? null);

  useEffect(() => {
    if (enemies.length === 0) return;
    const hit = saved.get(draftKey);
    if (hit && !hit.pending) {
      setAdvice(hit);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setAdvice(null);

    const load = async () => {
      try {
        const res = await fetch("/api/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            heroId,
            allyHeroIds: allies.filter((id) => id !== heroId),
            enemyHeroIds: enemies,
            role,
          }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]),
        });
        const json = (await res.json()) as ItemAdvice;
        if (!res.ok) throw new Error("Item request failed");
        saved.set(draftKey, json);
        if (!cancelled) setAdvice(json);
      } catch (e) {
        if (controller.signal.aborted || cancelled) return;
        console.error("Item request failed", e);
      }
    };

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [draftKey, heroId, role, allies, enemies]);

  if (enemies.length === 0 || !advice || advice.pending) return null;

  const lines = advice.options.flatMap((option) => {
    const row = option.evidence.find((entry) => entry.relation === "enemy");
    if (!row) return [];
    const against = heroById.get(row.heroId)?.localizedName ?? "that hero";
    return [{ option, against, row }];
  });
  if (lines.length === 0) return null;

  return (
    <div className="mt-2 ml-9 space-y-1">
      {lines.map(({ option, against, row }) => {
        const src = itemIcon(option.name);
        return (
          <p key={option.itemId} className="flex items-center gap-2 text-[11px] text-slate-300">
            {src ? (
              <img src={src} alt={option.label} width={44} height={32} className="rounded-sm" />
            ) : null}
            <span>
              {option.label} against {against}. {pct(row.withWinRate)} with it in {row.withGames} games,{" "}
              {pct(row.withoutWinRate)} without it in {row.withoutGames}.
            </span>
          </p>
        );
      })}
    </div>
  );
}

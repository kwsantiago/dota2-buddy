import { useEffect, useState } from "react";
import type { DraftStore } from "../hooks/useDraftStore";
import type { CoachAnswer, DraftItems } from "../types";
import { Icon, pct } from "./ItemBuild";

export function DraftItemsPanel({ store }: { store: DraftStore }) {
  const { draft, heroById, connected, dataStatus } = store;
  const [items, setItems] = useState<DraftItems | null>(null);

  useEffect(() => {
    if (draft.enemyPicks.length === 0) {
      setItems(null);
      return;
    }
    const controller = new AbortController();
    fetch("/api/answers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(setItems)
      .catch((e) => {
        if (controller.signal.aborted) return;
        console.error("Draft item request failed", e);
        setItems(null);
      });
    return () => controller.abort();
  }, [draft, connected, dataStatus]);

  if (!items?.ready) return null;
  const name = (id: number) => heroById.get(id)?.localizedName ?? "them";
  const line = (row: CoachAnswer, start: boolean) => (
    <div key={`${start}-${row.key}`} className="flex items-center gap-1.5">
      <Icon entry={row} kind="items" />
      <span>
        <span className="text-slate-100">{row.label}</span>
        {start && " to start"}:{" "}
        {row.against
          .map((a) => `${pct(a.rate ?? 0)} of pros into ${name(a.heroId)}, usually ${pct(a.usual ?? 0)}`)
          .join("; ")}
      </span>
    </div>
  );

  return (
    <div className="px-4 py-2 border-b border-white/5 text-[11px] text-slate-300 space-y-1">
      <div className="text-slate-400">Items into this draft</div>
      {items.start.map((row) => line(row, true))}
      {items.answers.map((row) => line(row, false))}
      {items.quiet.length > 0 && (
        <div className="text-muted">
          Nothing changes into{" "}
          {items.quiet
            .map(({ heroId, games, enough }) =>
              enough
                ? `${name(heroId)} (${games.toLocaleString("en-US")} pro lanes)`
                : `${name(heroId)} (only ${games} pro lanes, too few to tell)`
            )
            .join(", ")}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import type { DraftStore } from "../hooks/useDraftStore";
import type { LaneOpponent } from "../types";
import { HeroPortrait } from "./HeroPortrait";

const POSITION: Record<number, string> = {
  1: "their carry",
  2: "their mid",
  3: "their offlaner",
  4: "their soft support",
  5: "their hard support",
};

export function LanePanel({ store }: { store: DraftStore }) {
  const { draft, heroById, connected, dataStatus } = store;
  const [rows, setRows] = useState<LaneOpponent[]>([]);

  useEffect(() => {
    if (draft.yourRole === 0) {
      setRows([]);
      return;
    }
    const controller = new AbortController();
    fetch("/api/opponents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(setRows)
      .catch((e) => {
        if (controller.signal.aborted) return;
        console.error("Lane request failed", e);
        setRows([]);
      });
    return () => controller.abort();
  }, [draft, connected, dataStatus]);

  if (rows.length === 0) return null;
  const roles = [...new Set(rows.map((row) => row.role))];

  return (
    <div className="px-4 py-2 border-b border-white/5 text-[11px] space-y-1.5">
      <div className="text-slate-400">Likely in your lane</div>
      {roles.map((role) => (
        <div key={role} className="flex items-center gap-2 flex-wrap">
          <span className="text-muted w-28">{POSITION[role]}</span>
          {rows
            .filter((row) => row.role === role)
            .map((row) => {
              const hero = heroById.get(row.heroId);
              if (!hero) return null;
              return (
                <span
                  key={row.heroId}
                  title={hero.localizedName}
                  className={`flex items-center gap-1 ${row.shown ? "text-enemy" : "text-slate-300"}`}
                >
                  <HeroPortrait hero={hero} size="sm" />
                  {Math.round(row.chance * 100)}%
                </span>
              );
            })}
        </div>
      ))}
    </div>
  );
}

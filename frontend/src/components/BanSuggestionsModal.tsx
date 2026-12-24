import { useEffect, useRef, useState } from "react";
import type { BanSuggestion, Hero } from "../types";
import { HeroPortrait } from "./HeroPortrait";

interface Props {
  open: boolean;
  onClose: () => void;
  heroes: Hero[];
  role: number;
}

export function BanSuggestionsModal({ open, onClose, heroes, role }: Props) {
  const [suggestions, setSuggestions] = useState<BanSuggestion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const heroById = new Map(heroes.map((h) => [h.id, h]));

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setSuggestions(null);
    setLoading(true);
    setError(null);
    fetch(`/api/bans?role=${role}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => setSuggestions(j.suggestions ?? []))
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, role]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ban-suggestions-title"
        tabIndex={-1}
        className="panel w-full max-w-2xl max-h-[90vh] flex flex-col focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-header">
          <h2
            id="ban-suggestions-title"
            className="text-sm font-semibold uppercase tracking-wide text-slate-300"
          >
            Pre-queue ban suggestions
          </h2>
          <button onClick={onClose} className="btn-ghost">
            Close
          </button>
        </div>

        <div className="p-4 overflow-y-auto">
          <p className="text-xs text-muted mb-4 max-w-xl">
            {role === 0 ? "For any role" : `For position ${role}`}: heroes who show up often and hurt the most good picks. Set them in the Dota 2 Heroes tab before you queue.
          </p>

          {loading && (
            <div className="text-center text-muted text-sm py-8">
              Computing…
            </div>
          )}
          {error && (
            <div className="text-xs text-enemy mt-2">{error}</div>
          )}
          {suggestions && suggestions.length === 0 && (
            <div className="text-sm text-muted py-8 text-center max-w-md mx-auto">
              No ban suggestions yet. Run{" "}
              <code className="bg-bg-elevated px-1 rounded">npm run fetch-data</code> first.
            </div>
          )}
          {suggestions && suggestions.length > 0 && (
            <div className="space-y-2">
              {suggestions.map((s, i) => {
                const hero = heroById.get(s.heroId);
                return (
                  <div
                    key={s.heroId}
                    className="bg-bg-elevated rounded-md p-3 flex items-start gap-3"
                  >
                    <div className="w-6 text-center text-muted text-sm font-semibold pt-1">
                      {i + 1}
                    </div>
                    {hero && <HeroPortrait hero={hero} size="md" />}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="font-semibold text-slate-100">
                          {hero?.localizedName ?? `Hero ${s.heroId}`}
                        </div>
                        <div className="text-muted text-xs tabular-nums">
                          on a team in {Math.round(s.chance * 100)}% of games
                        </div>
                      </div>
                      <div className="text-[11px] text-muted mt-1">
                        Hurts{" "}
                        {s.hurts.map((pair, j) => (
                          <span key={pair.heroId}>
                            {j > 0 && ", "}
                            <span className="text-slate-300">
                              {heroById.get(pair.heroId)?.localizedName}
                            </span>{" "}
                            {pair.points.toFixed(1)}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

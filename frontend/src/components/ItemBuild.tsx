import { useEffect, useState } from "react";
import type { Hero, ItemAdvice } from "../types";

const ITEM_ICON = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/items";
const ABILITY_ICON = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/abilities";
const LEVELS = [1, 2, 3, 4, 5, 6, 7];

const saved = new Map<string, ItemAdvice>();

function itemIcon(name: string): string | null {
  return /^[a-z0-9_]+$/.test(name) ? `${ITEM_ICON}/${name}.png` : null;
}

function abilityIcon(name: string): string | null {
  return /^[a-z0-9_]+$/.test(name) ? `${ABILITY_ICON}/${name}.png` : null;
}

function SkillGrid({ skills }: { skills: ItemAdvice["skills"] }) {
  if (skills.length === 0) return null;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1 pl-8">
        {LEVELS.map((level) => (
          <span key={level} className="w-5 text-center text-[10px] text-muted">
            {level}
          </span>
        ))}
      </div>
      {skills.map((row) => {
        const src = abilityIcon(row.icon);
        return (
          <div key={row.icon || row.name} className="flex items-center gap-1" title={row.name}>
            {src ? (
              <img src={src} alt={row.name} width={28} height={28} className="rounded-sm" />
            ) : (
              <span className="w-7 text-[10px] text-slate-300 truncate">{row.name}</span>
            )}
            {LEVELS.map((level) => {
              const on = row.levels.includes(level);
              return (
                <span
                  key={level}
                  className={`w-5 h-5 rounded-sm text-[10px] font-semibold flex items-center justify-center ${
                    on ? "bg-accent text-bg" : "bg-white/5 text-transparent"
                  }`}
                >
                  {level}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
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
  const [open, setOpen] = useState(false);
  const draftKey = `${heroId}|${role}|${allies.filter((id) => id !== heroId).join(",")}|${enemies.join(",")}`;
  const [advice, setAdvice] = useState<ItemAdvice | null>(() => saved.get(draftKey) ?? null);

  useEffect(() => {
    if (!open) return;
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
  }, [open, draftKey, heroId, role, allies, enemies]);

  const build = advice?.standardBuild?.items ?? [];
  const picks = enemies.length > 0 ? advice?.options.slice(0, 3) ?? [] : [];

  return (
    <details
      className="mt-2 ml-9"
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer text-[11px] text-accent/90 hover:text-accent">
        Build
      </summary>
      {open && advice && !advice.pending && (
        <div className="mt-2 space-y-2">
          <p className="text-[11px] text-muted">
            {advice.positionNote} {advice.sampleMatches} games
          </p>
          <SkillGrid skills={advice.skills} />
          {build.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap">
              {build.map((item) => {
                const src = itemIcon(item.name);
                return (
                  <span key={item.itemId} title={item.label} className="inline-flex items-center gap-1 mr-1">
                    {src && <img src={src} alt="" width={28} height={20} className="rounded-sm" />}
                    <span className="text-[10px] text-slate-300">{item.label}</span>
                  </span>
                );
              })}
            </div>
          )}
          {picks.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] uppercase tracking-wider text-muted">Against this draft</span>
              {picks.map((option) => {
                const line = option.evidence.find((row) => row.relation === "enemy");
                const against = line ? heroById.get(line.heroId) : undefined;
                const src = itemIcon(option.name);
                const detail = line
                  ? `${option.label} vs ${against?.localizedName ?? "enemy"}, ${line.withWinRate}% with it in ${line.withGames} and ${line.withoutWinRate}% without in ${line.withoutGames}`
                  : option.label;
                return (
                  <span key={option.itemId} title={detail} className="inline-flex items-center gap-1">
                    {src && <img src={src} alt="" width={28} height={20} className="rounded-sm" />}
                    <span className="text-[10px] text-slate-300">
                      {option.label}
                      {against ? ` vs ${against.localizedName}` : ""}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
      {open && advice?.pending && (
        <p className="mt-1 text-[11px] text-muted">Not saved yet.</p>
      )}
    </details>
  );
}

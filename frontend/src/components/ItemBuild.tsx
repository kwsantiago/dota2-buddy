import { useEffect, useState } from "react";
import type { CoachAdvice, CoachAnswer, Hero, NamedKey } from "../types";

const CDN = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react";

const saved = new Map<string, CoachAdvice>();

function Icon({ entry, kind }: { entry: NamedKey; kind: "items" | "abilities" }) {
  return (
    <img
      src={`${CDN}/${kind}/${entry.key}.png`}
      alt={entry.label}
      title={entry.label}
      className="h-6 rounded-sm"
    />
  );
}

function sourceNote(advice: CoachAdvice): string {
  if (advice.source === "ranked") {
    return `From ${advice.games.toLocaleString("en-US")} ranked games at Crusader and Archon.`;
  }
  if (advice.source === "yours") return "From your own guide.";
  if (advice.source === "patch") return `From ${advice.games} league games on this patch.`;
  if (advice.source === "older") {
    return `From ${advice.games} league games, mostly before this patch. Check the skills in game.`;
  }
  return "No builds yet. Run npm run fetch-shape.";
}

export function HeroBuildCard({
  heroId,
  role,
  enemies,
  heroById,
  dataVersion,
}: {
  heroId: number;
  role: number;
  enemies: number[];
  heroById: Map<number, Hero>;
  dataVersion: string;
}) {
  const key = `${heroId}|${role}|${enemies.join(",")}|${dataVersion}`;
  const [advice, setAdvice] = useState<CoachAdvice | null>(() => saved.get(key) ?? null);

  useEffect(() => {
    const hit = saved.get(key);
    if (hit) {
      setAdvice(hit);
      return;
    }
    // Better empty for a moment than advice for the last draft.
    setAdvice(null);
    const controller = new AbortController();
    fetch("/api/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ heroId, role, enemyHeroIds: enemies }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((json: CoachAdvice) => {
        if (json.ready) saved.set(key, json);
        setAdvice(json);
      })
      .catch((e) => {
        if (!controller.signal.aborted) console.error("Build request failed", e);
      });
    return () => controller.abort();
  }, [key, heroId, role, enemies]);

  if (!advice) return null;

  const answers = (rows: CoachAnswer[]) =>
    rows.map((row) => (
      <span key={row.key} className="flex items-center gap-1.5">
        <Icon entry={row} kind="items" />
        {row.label},{" "}
        {row.against
          .map((a) => {
            const name = heroById.get(a.heroId)?.localizedName ?? "them";
            return a.more ? `${a.more}x as often into ${name}` : `your guide, into ${name}`;
          })
          .join(", ")}
      </span>
    ));

  return (
    <div className="mt-2 ml-9 space-y-2 text-[11px] text-slate-300">
      {advice.start.length > 0 && (
        <Row label="Start">
          {advice.start.map((item, i) => (
            <Icon key={i} entry={item} kind="items" />
          ))}
        </Row>
      )}
      {advice.swaps.length > 0 && <Row label="This lane">{answers(advice.swaps)}</Row>}
      {advice.core.length > 0 && (
        <Row label="Core">
          {advice.core.map((item) => (
            <span key={item.key} className="flex items-center gap-1">
              <Icon entry={item} kind="items" />
              <span className="text-muted">{item.minute}m</span>
            </span>
          ))}
        </Row>
      )}
      {advice.answers.length > 0 && <Row label="Into them">{answers(advice.answers)}</Row>}
      {advice.skills.length > 0 && (
        <Row label="Skills">
          {advice.skills.map((skill, i) => (
            <span key={i} className="flex flex-col items-center">
              <Icon entry={skill} kind="abilities" />
              <span className="text-muted text-[9px]">{i + 1}</span>
            </span>
          ))}
        </Row>
      )}
      <div className="text-muted text-[10px]">
        {advice.startAtRank && "Starting items from ranked games at Crusader and Archon. "}
        {sourceNote(advice)}
        {advice.fromRole != null &&
          ` Hardly anyone plays this hero here, so this is its position ${advice.fromRole} build.`}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-muted w-14">{label}</span>
      {children}
    </div>
  );
}

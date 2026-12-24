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

function pct(share: number): string {
  return `${Math.round(share * 100)}%`;
}

const START_SOURCE: Record<NonNullable<CoachAdvice["source"]>, string> = {
  yours: "your guide",
  patch: "league games on this patch",
  older: "older league games",
  high: "Divine and Immortal",
  ranked: "Crusader and Archon",
};

const OFFLANE = 3;
// Net lanes in 100, compared with the usual for the role.
const ROUGH_LANE = -5;

// Bracers are how an offlaner gets tanky enough to stay in a lane it is losing.
function bracerNote(early: CoachAdvice["early"], role: number, laneNet: number | null): string | null {
  if (role !== OFFLANE) return null;
  const has = early.find((item) => item.key === "bracer");
  const rough = laneNet !== null && laneNet <= ROUGH_LANE;
  if (has && has.copies >= 2) return null;
  if (rough) return has ? "Rough lane, get a second Bracer." : "Rough lane, get a Bracer.";
  return has ? "Second Bracer if you are not tanky enough." : null;
}

function recordLine({ share, rank, high, pro }: CoachAdvice["record"]): string {
  const exact = (rate: number) => `${(rate * 100).toFixed(1)}%`;
  return [
    `Played in ${exact(share)} of games in this role`,
    rank && `wins ${exact(rank.rate)} at your rank`,
    high && `${exact(high.rate)} at Divine and Immortal`,
    pro &&
      (pro.games > 0
        ? `pros ${pro.wins}-${pro.games - pro.wins} this patch`
        : "no pro games this patch"),
  ]
    .filter(Boolean)
    .join(", ");
}

function sourceNote(advice: CoachAdvice): string {
  if (advice.source === "ranked") {
    return `From ${advice.games.toLocaleString("en-US")} ranked games at Crusader and Archon.`;
  }
  if (advice.source === "high") {
    return `From ${advice.games.toLocaleString("en-US")} ranked games at Divine and Immortal.`;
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
  laneNet,
}: {
  heroId: number;
  role: number;
  enemies: number[];
  heroById: Map<number, Hero>;
  dataVersion: string;
  laneNet: number | null;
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

  const bracer = bracerNote(advice.early, role, laneNet);

  const answers = (rows: CoachAnswer[]) =>
    rows.map((row) => (
      <span key={row.key} className="flex items-center gap-1.5">
        <Icon entry={row} kind="items" />
        {row.label}:{" "}
        {row.against
          .map((a) => {
            const name = heroById.get(a.heroId)?.localizedName ?? "them";
            return a.rate !== undefined && a.usual !== undefined
              ? `${pct(a.rate)} of pros into ${name}, usually ${pct(a.usual)}`
              : `your guide, into ${name}`;
          })
          .join(", ")}
      </span>
    ));

  return (
    <div className="mt-2 ml-9 space-y-2 text-[11px] text-slate-300">
      <div className="text-muted">{recordLine(advice.record)}</div>
      {advice.start.length > 0 && (
        <Row label="Start">
          {advice.start.map((item, i) => (
            <Icon key={i} entry={item} kind="items" />
          ))}
          {advice.afterRunes.length > 0 && (
            <span className="flex items-center gap-1">
              then
              {advice.afterRunes.map((item) => (
                <Icon key={item.key} entry={item} kind="items" />
              ))}
              with rune gold
            </span>
          )}
        </Row>
      )}
      {advice.swaps.length > 0 && <Row label="This lane">{answers(advice.swaps)}</Row>}
      {(advice.early.length > 0 || bracer) && (
        <Row label="Lane">
          {advice.early.map((item) => (
            <span key={item.key} className="flex items-center gap-1">
              <Icon entry={item} kind="items" />
              <span className="text-muted">
                {item.copies > 1 && `x${item.copies} `}
                {item.minute}m
              </span>
            </span>
          ))}
          {bracer && <span>{bracer}</span>}
        </Row>
      )}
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
      {advice.quiet.length > 0 && (
        <Row label="No change">
          <span className="text-muted">
            {advice.quiet
              .map(({ heroId: id, games, enough }) => {
                const name = heroById.get(id)?.localizedName ?? "them";
                return enough
                  ? `${name} (${games.toLocaleString("en-US")} pro lanes)`
                  : `${name} (only ${games} pro lanes, too few to tell)`;
              })
              .join(", ")}
          </span>
        </Row>
      )}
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
        {advice.startSource && `Starting items from ${START_SOURCE[advice.startSource]}. `}
        {advice.startRole != null && `Starting items are from position ${advice.startRole}. `}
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

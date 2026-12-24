import { useState, type ReactNode } from "react";
import type { DraftStore } from "../hooks/useDraftStore";
import type { Hero, PairPoints, Recommendation, ScoreFactors, ScorePoints } from "../types";
import { HeroPortrait } from "./HeroPortrait";
import { HeroBuildCard } from "./ItemBuild";
import { LanePanel } from "./LanePanel";

interface Props {
  store: DraftStore;
}

export function Recommendations({ store }: Props) {
  const { recommendations, heroById, draft } = store;

  return (
    <div className="panel flex flex-col h-full">
      <div className="panel-header">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-300">
          Recommended Picks
        </h2>
        <RolePicker store={store} />
      </div>

      <ScoreLegend store={store} />
      <LanePanel store={store} />

      <div className="p-3 flex-1 overflow-y-auto space-y-2">
        {recommendations.length === 0 ? (
          <div className="text-center text-muted text-sm py-12">
            {draft.poolOnly
              ? "No heroes in this role have 3 stars or more."
              : "Add picks below to see recommendations"}
          </div>
        ) : (
          recommendations.map((rec, idx) => (
            <RecRow
              key={rec.heroId}
              rec={rec}
              rank={idx + 1}
              heroById={heroById}
              draftAllies={draft.allyPicks}
              draftEnemies={draft.enemyPicks}
              yourRole={draft.yourRole}
              strengthOn={draft.factors?.winRate === true}
              bans={draft.bans}
              factors={draft.factors}
              dataVersion={store.dataStatus?.dataLoadedAt ?? ""}
            />
          ))
        )}
      </div>
    </div>
  );
}

const FACTORS: Array<{ key: keyof ScoreFactors; label: string; title: string }> = [
  {
    key: "winRate",
    label: "hero strength",
    title: "How often this hero wins in your role at Crusader and Archon. Off by default, so the draft decides the order.",
  },
  {
    key: "counter",
    label: "counters",
    title: "What each matchup adds beyond how strong the two heroes are. Hidden positions count by how likely each hero is.",
  },
  { key: "synergy", label: "team", title: "How well the hero does alongside your allies." },
  {
    key: "lane",
    label: "lane",
    title: "Real lane results against the enemies you will probably face. A hero who is good in every lane gets nothing extra, one who is bad in every lane loses points.",
  },
  { key: "scale", label: "scaling", title: "Whether the hero holds up past 35 minutes. Only a weakness counts." },
  {
    key: "impact",
    label: "impact",
    title: "Tower damage, hero damage, and disables in long games, ranked inside the role. Only a weakness counts.",
  },
];

const STALE_DAYS = 7;

function daysOld(date: string): number {
  return Math.floor((Date.now() - Date.parse(date)) / 86_400_000);
}

function dataWarnings(status: DraftStore["dataStatus"]): string[] {
  if (!status) return [];
  const check = (name: string, date: string | null, command: string) => {
    if (!date) return [`No ${name} yet. Run ${command}.`];
    const days = daysOld(date);
    return days >= STALE_DAYS ? [`The ${name} is ${days} days old. Run ${command}.`] : [];
  };
  return [
    ...check("matchup data", status.generatedAt, "npm run fetch-data"),
    ...check("lane and role data", status.lanesGeneratedAt, "npm run fetch-shape"),
  ];
}

function ScoreLegend({ store }: { store: DraftStore }) {
  const factors = store.draft.factors;
  const poolOn = store.draft.poolOnly === true;
  const strengthOn = factors?.winRate === true;
  const warnings = dataWarnings(store.dataStatus);
  return (
    <div className="px-4 py-2 border-b border-white/5 text-[10px] text-muted flex items-center gap-2 flex-wrap">
      <span className="text-slate-400 w-full">
        {strengthOn
          ? "Estimated win chance. Hero strength is on, so generally strong heroes lead more often."
          : "Points of win chance this draft gives each hero, from the enemies shown and the likely ones still hidden."}
      </span>
      {warnings.map((warning) => (
        <span key={warning} className="text-enemy w-full">
          {warning}
        </span>
      ))}
      {FACTORS.map((factor) => (
        <FactorButton
          key={factor.key}
          on={factors?.[factor.key] === true}
          title={factor.title}
          onClick={() => store.setFactor(factor.key, factors?.[factor.key] !== true)}
        >
          <b>{factor.label}</b>
        </FactorButton>
      ))}
      <FactorButton
        on={poolOn}
        title="Only heroes you marked at 3 stars or more. Off, the list ignores your hero pool."
        onClick={() => store.setPool(!poolOn)}
      >
        <b>pool</b> · your heroes
      </FactorButton>
    </div>
  );
}

function FactorButton({
  on,
  title,
  onClick,
  children,
}: {
  on: boolean;
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`rounded border px-1.5 py-0.5 ${
        on
          ? "border-accent/50 bg-accent/20 text-accent"
          : "border-white/10 text-muted hover:text-slate-200"
      }`}
    >
      {children}
    </button>
  );
}

const EXPLAIN_TIMEOUT_MS = 30000;

// An explanation is only valid for the draft it was requested for.
type ExplainState =
  | { draftKey: string; status: "loading" }
  | { draftKey: string; status: "ready"; text: string }
  | { draftKey: string; status: "error" };

const ROLE_NAME: Record<number, string> = {
  1: "Safe",
  2: "Mid",
  3: "Off",
  4: "Soft",
  5: "Hard",
};

const PARTS: Array<[key: keyof ScorePoints, label: string]> = [
  ["hero", "hero"],
  ["counter", "counters"],
  ["team", "team"],
  ["lane", "lane"],
  ["fit", "not an offlaner"],
  ["shape", "weak spots"],
];

function signed(points: number): string {
  return points > 0 ? `+${points.toFixed(1)}` : points.toFixed(1);
}

function pointColor(points: number): string {
  if (points >= 1) return "text-ally";
  return points <= -1 ? "text-enemy" : "text-slate-300";
}

function RecRow({
  rec,
  rank,
  heroById,
  draftAllies,
  draftEnemies,
  yourRole,
  strengthOn,
  bans,
  factors,
  dataVersion,
}: {
  rec: Recommendation;
  rank: number;
  heroById: Map<number, Hero>;
  draftAllies: number[];
  draftEnemies: number[];
  yourRole: number;
  strengthOn: boolean;
  bans: number[];
  factors: ScoreFactors | undefined;
  dataVersion: string;
}) {
  const hero = heroById.get(rec.heroId);
  const [explain, setExplain] = useState<ExplainState | null>(null);
  const lane = yourRole === 0 ? rec.suggestedPosition : yourRole;
  const [open, setOpen] = useState<boolean | null>(null);
  const showBuild = open ?? rank === 1;
  const roleName = ROLE_NAME[lane] ?? `Pos ${lane}`;

  if (!hero) return null;

  const draftKey = `${yourRole}|${draftAllies.join(",")}|${draftEnemies.join(",")}|${bans.join(",")}|${JSON.stringify(factors)}|${dataVersion}`;
  const current = explain?.draftKey === draftKey ? explain : null;

  const fetchExplanation = async () => {
    if (current && current.status !== "error") return;
    setExplain({ draftKey, status: "loading" });
    try {
      const res = await fetch("/api/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          heroId: hero.id,
          allyHeroIds: draftAllies,
          enemyHeroIds: draftEnemies,
          yourRole: lane,
          bans,
          factors,
        }),
        signal: AbortSignal.timeout(EXPLAIN_TIMEOUT_MS),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setExplain((prev) =>
        prev?.draftKey === draftKey
          ? { draftKey, status: "ready", text: json.explanation }
          : prev
      );
    } catch (e) {
      console.error("Explain request failed", e);
      setExplain((prev) =>
        prev?.draftKey === draftKey ? { draftKey, status: "error" } : prev
      );
    }
  };

  return (
    <div className="bg-bg-elevated rounded-md p-2.5 hover:bg-bg-hover transition-colors">
      <div className="flex items-center gap-3">
        <div className="w-6 text-center text-muted text-sm font-semibold">
          {rank}
        </div>
        <HeroPortrait hero={hero} size="md" />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <div className="font-semibold text-slate-100 truncate">
              {hero.localizedName}
            </div>
            <div className="text-right">
              <div
                className={`font-bold text-lg leading-none ${
                  rec.totalScore < 50 ? "text-enemy" : "text-accent"
                }`}
              >
                {strengthOn ? `${rec.totalScore.toFixed(1)}%` : signed(rec.totalScore - 50)}
              </div>
              <div className="text-[10px] text-muted mt-0.5">
                {rec.points.offRole < 0 ? `rarely ${roleName}` : roleName}
                {rec.winRate != null && (
                  <span
                    className={rec.winRate < 0.48 ? "text-enemy" : ""}
                    title="How often this hero wins in this role at Crusader and Archon. Does not change the order unless hero strength is on."
                  >
                    {" "}· wins {(rec.winRate * 100).toFixed(1)}%
                  </span>
                )}
              </div>
            </div>
          </div>
          {yourRole === 0 && rec.roleScores && rec.roleScores.length > 0 && (
            <div className="flex items-center gap-1.5 text-[11px] mt-1 flex-wrap">
              {rec.roleScores.map((row) => {
                const best = row.role === rec.suggestedPosition;
                return (
                  <span
                    key={row.role}
                    className={`rounded px-1.5 py-0.5 tabular-nums ${
                      best
                        ? "bg-accent/20 text-accent"
                        : row.totalScore < 50
                          ? "bg-enemy/10 text-enemy/80"
                          : "bg-bg-panel text-slate-300"
                    }`}
                    title={`${ROLE_NAME[row.role] ?? row.role} lane ${row.laneNet ?? "-"} scale ${row.breakdown.scaleScore ?? "-"} impact ${row.breakdown.impactScore ?? "-"}`}
                  >
                    {row.role} {ROLE_NAME[row.role]} {row.totalScore.toFixed(0)}
                  </span>
                );
              })}
            </div>
          )}
          <div className="flex items-center gap-3 text-[11px] text-muted mt-0.5 flex-wrap">
            {PARTS.filter(([key]) => rec.points[key] !== 0).map(([key, label]) => (
              <span
                key={key}
                className="tabular-nums"
                title={
                  key === "shape"
                    ? `scaling ${rec.breakdown.scaleScore ?? "-"}, impact ${rec.breakdown.impactScore ?? "-"}`
                    : key === "fit"
                      ? "Position 3 brings a tank and an initiator. An ally who covers the missing one removes this, and the chance that a later pick covers it makes it smaller."
                      : key === "lane" && rec.laneNet != null
                      ? `Expected to win ${rec.laneNet > 0 ? "+" : ""}${rec.laneNet} net lanes in 100 against this lane, compared with the usual for the role`
                      : key === "hero" && rec.winRate != null
                      ? `Wins ${(rec.winRate * 100).toFixed(1)}% in this role`
                      : undefined
                }
              >
                {key === "fit" && rec.needs ? `team lacks ${rec.needs}` : label} <span className={pointColor(rec.points[key])}>{signed(rec.points[key])}</span>
              </span>
            ))}
            <button
              onClick={() => setOpen(!showBuild)}
              className="ml-auto text-[10px] uppercase tracking-wider text-accent/80 hover:text-accent px-1.5 py-0.5 rounded border border-accent/20 hover:border-accent/50"
            >
              {showBuild ? "hide build" : "build"}
            </button>
            <button
              onClick={fetchExplanation}
              disabled={current?.status === "loading"}
              className="text-[10px] uppercase tracking-wider text-accent/80 hover:text-accent disabled:text-muted px-1.5 py-0.5 rounded border border-accent/20 hover:border-accent/50"
              title="Get a one-sentence reasoning from Claude"
            >
              {current?.status === "loading"
                ? "thinking…"
                : current?.status === "ready"
                  ? "why ✓"
                  : "why?"}
            </button>
          </div>
          <PairList label="vs" rows={rec.matchups} heroById={heroById} />
          {rec.hiddenCarry !== 0 && (
            <div className="text-[11px] text-muted mt-0.5">
              likely carries{" "}
              <span className={pointColor(rec.hiddenCarry)}>{signed(rec.hiddenCarry)}</span>
            </div>
          )}
          <PairList label="watch for" rows={rec.risks} heroById={heroById} />
        </div>
      </div>
      {current?.status === "ready" && (
        <div className="mt-2 pl-9 text-xs text-slate-300 leading-relaxed border-l-2 border-accent/30 ml-3 pl-3">
          {current.text}
        </div>
      )}
      {current?.status === "error" && (
        <div className="mt-2 pl-9 text-xs text-enemy/80">
          Couldn't get an explanation, try again.
        </div>
      )}
      {showBuild && (
        <HeroBuildCard
          heroId={hero.id}
          role={lane}
          enemies={draftEnemies}
          heroById={heroById}
          dataVersion={dataVersion}
        />
      )}
    </div>
  );
}

function PairList({
  label,
  rows,
  heroById,
}: {
  label: string;
  rows: PairPoints[];
  heroById: Map<number, Hero>;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="text-[11px] text-muted mt-0.5">
      {label}{" "}
      {rows.map((row, i) => (
        <span key={row.heroId} className="tabular-nums">
          {i > 0 && ", "}
          {heroById.get(row.heroId)?.localizedName}{" "}
          <span className={pointColor(row.points)}>{signed(row.points)}</span>
        </span>
      ))}
    </div>
  );
}

function RolePicker({ store }: { store: DraftStore }) {
  return (
    <div className="flex items-center gap-1 text-xs">
      <span className="text-muted mr-1">Role</span>
      {[1, 2, 3, 4, 5].map((r) => (
        <button
          key={r}
          onClick={() => store.setRole(r)}
          className={`w-6 h-6 rounded ${
            store.draft.yourRole === r
              ? "bg-accent/30 text-accent border border-accent/50"
              : "bg-bg-elevated text-muted hover:text-slate-200"
          }`}
        >
          {r}
        </button>
      ))}
      <button
        onClick={() => store.setRole(0)}
        className={`h-6 px-1.5 rounded text-[10px] ${
          store.draft.yourRole === 0
            ? "bg-accent/30 text-accent border border-accent/50"
            : "bg-bg-elevated text-muted hover:text-slate-200"
        }`}
      >
        All
      </button>
    </div>
  );
}

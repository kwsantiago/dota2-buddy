import { useState, type ReactNode } from "react";
import type { DraftStore } from "../hooks/useDraftStore";
import type { Hero, PairPoints, Recommendation, ScoreFactors, ScorePoints } from "../types";
import { HeroPortrait } from "./HeroPortrait";
import { DraftItemsPanel } from "./DraftItemsPanel";
import { DraftNotes, HeroBuildCard } from "./ItemBuild";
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
      <DraftItemsPanel store={store} />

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
    key: "counter",
    label: "counters",
    title: "What each matchup adds beyond how strong the two heroes are. Hidden positions count by how likely each hero is. This has the most say.",
  },
  { key: "synergy", label: "team", title: "How well the hero does alongside your allies." },
  {
    key: "lane",
    label: "laning",
    title: "Real lane results for this hero, against the enemies you will probably face.",
  },
  { key: "scale", label: "scaling", title: "How the hero holds up past 35 minutes." },
  {
    key: "impact",
    label: "impact",
    title: "Tower damage, hero damage, and disables in long games, ranked inside the role.",
  },
  {
    key: "winRate",
    label: "win rate",
    title: "How often the hero wins in your role at Crusader and Archon. Capped low, so it cannot outrank a real counter.",
  },
];

const STALE_DAYS = 7;
// Rebuilt every two weeks, with a week to spare.
const ANSWER_DAYS = 21;

function daysOld(date: string): number {
  return Math.floor((Date.now() - Date.parse(date)) / 86_400_000);
}

function dataWarnings(status: DraftStore["dataStatus"]): string[] {
  if (!status) return [];
  const check = (name: string, date: string | null, command: string, limit = STALE_DAYS) => {
    if (!date) return [`No ${name} yet. Run ${command}.`];
    const days = daysOld(date);
    return days >= limit ? [`The ${name} is ${days} days old. Run ${command}.`] : [];
  };
  return [
    ...check("matchup data", status.generatedAt, "npm run fetch-data"),
    ...check("league build data", status.buildsGeneratedAt, "npm run fetch-data"),
    ...check("item answer data", status.answersGeneratedAt, "npm run fetch-data", ANSWER_DAYS),
    ...check("lane and role data", status.lanesGeneratedAt, "npm run fetch-shape"),
  ];
}

function ScoreLegend({ store }: { store: DraftStore }) {
  const factors = store.draft.factors;
  const poolOn = store.draft.poolOnly === true;
  const warnings = dataWarnings(store.dataStatus);
  return (
    <div className="px-4 py-2 border-b border-white/5 text-[10px] text-muted flex items-center gap-2 flex-wrap">
      <span className="text-slate-400 w-full">
        Points this draft gives each hero: matchups first, then laning, scaling, and impact, with a small say for win rate.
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

// Nobody reads the notes on the fortieth pick, and each one is a request.
const NOTED_PICKS = 12;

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
  ["counter", "counters"],
  ["team", "team"],
  ["lane", "laning"],
  ["scale", "scaling"],
  ["impact", "impact"],
  ["fit", "not an offlaner"],
  ["hero", "win rate"],
];

const HIDDEN_CORE: Record<number, string> = {
  1: "Their carry is",
  2: "Their mid is",
  3: "Their offlaner is",
};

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
  bans: number[];
  factors: ScoreFactors | undefined;
  dataVersion: string;
}) {
  const hero = heroById.get(rec.heroId);
  const [explain, setExplain] = useState<ExplainState | null>(null);
  const lane = yourRole === 0 ? rec.suggestedPosition : yourRole;
  const [showBuild, setShowBuild] = useState(false);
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
                {signed(rec.totalScore - 50)}
              </div>
              <div className="text-[10px] text-muted mt-0.5">
                {rec.points.offRole < 0 ? `rarely ${roleName}` : roleName}
                {rec.winRate != null && (
                  <span
                    className={rec.winRate < 0.48 ? "text-enemy" : ""}
                    title="How often this hero wins in this role at Crusader and Archon."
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
                  key === "scale" || key === "impact"
                    ? `${rec.breakdown[key === "scale" ? "scaleScore" : "impactScore"] ?? "-"} of 100 for this role`
                    : key === "fit"
                      ? "Position 3 brings a tank and an initiator. An ally who covers the missing one removes this, and the chance that a later pick covers it makes it smaller."
                      : key === "lane" && rec.laneNet != null
                      ? `Expected to win ${rec.laneNet > 0 ? "+" : ""}${rec.laneNet} net lanes in 100 against this lane, compared with the usual for the role`
                      : key === "hero" && rec.winRate != null
                      ? `Wins ${(rec.winRate * 100).toFixed(1)}% in this role at your rank. Results at Divine and Immortal count for more.`
                      : undefined
                }
              >
                {key === "fit" && rec.needs.length > 0 ? `team lacks ${rec.needs.join(" and ")}` : label} <span className={pointColor(rec.points[key])}>{signed(rec.points[key])}</span>
              </span>
            ))}
            <button
              onClick={() => setShowBuild(!showBuild)}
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
          {rec.outlook && (
            <div className="text-[11px] text-muted mt-0.5">
              {HIDDEN_CORE[rec.outlook.role]} still hidden: good into{" "}
              <span className="text-ally">{Math.round(rec.outlook.good * 100)}%</span> of likely
              picks, bad into{" "}
              <span className="text-enemy">{Math.round(rec.outlook.bad * 100)}%</span>
              {rec.outlook.worst.length > 0 &&
                ` (${rec.outlook.worst
                  .map((row) => heroById.get(row.heroId)?.localizedName)
                  .join(", ")})`}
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
      {rank <= NOTED_PICKS && draftEnemies.length > 0 && (
        <DraftNotes
          heroId={hero.id}
          role={lane}
          enemies={draftEnemies}
          dataVersion={dataVersion}
          laneNet={rec.laneNet}
          heroById={heroById}
        />
      )}
      {showBuild && (
        <HeroBuildCard
          heroId={hero.id}
          role={lane}
          enemies={draftEnemies}
          dataVersion={dataVersion}
          heroById={heroById}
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

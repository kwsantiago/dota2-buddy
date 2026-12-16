import { useState, type ReactNode } from "react";
import type { DraftStore } from "../hooks/useDraftStore";
import type { Hero, Recommendation, ScoreFactors } from "../types";
import { HeroPortrait } from "./HeroPortrait";
import { HeroItems } from "./ItemBuild";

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
            />
          ))
        )}
      </div>
    </div>
  );
}

const FACTORS: Array<{ key: keyof ScoreFactors; label: string; hint: string; title: string }> = [
  {
    key: "lane",
    label: "lane",
    hint: "lane",
    title: "Wins the lane. A hero with no note is left out of this part, not scored down.",
  },
  {
    key: "scale",
    label: "scale",
    hint: "scaling",
    title: "Still a threat after 30 minutes. A hero with no note is left out of this part, not scored down.",
  },
  {
    key: "impact",
    label: "impact",
    hint: "impact",
    title: "Can kill or take a tower when the team is behind. A hero with no note is left out of this part, not scored down.",
  },
  {
    key: "counter",
    label: "counter",
    hint: "edge vs enemy picks",
    title: "How this hero pairs against the enemy picks, from the games, not from who plays the hero.",
  },
  {
    key: "synergy",
    label: "synergy",
    hint: "fits ally team",
    title: "How well this hero's roles fill the gaps in the ally team.",
  },
  {
    key: "meta",
    label: "meta",
    hint: "bracket win rate",
    title: "This hero's overall win rate at your bracket. Off, win rate does not move the list.",
  },
];

function ScoreLegend({ store }: { store: DraftStore }) {
  const factors = store.draft.factors;
  const poolOn = store.draft.poolOnly === true;
  return (
    <div className="px-4 py-2 border-b border-white/5 text-[10px] text-muted flex items-center gap-2 flex-wrap">
      <span className="text-slate-400">0-100 scores</span>
      {FACTORS.map((factor) => (
        <FactorButton
          key={factor.key}
          on={factors?.[factor.key] !== false}
          title={factor.title}
          onClick={() => store.setFactor(factor.key, factors?.[factor.key] === false)}
        >
          <b>{factor.label}</b> · {factor.hint}
        </FactorButton>
      ))}
      <FactorButton
        on={poolOn}
        title="Only heroes you marked at 3 stars or more. Off, the list ignores your hero pool."
        onClick={() => store.setPool(!poolOn)}
      >
        <b>pool</b> · your heroes
      </FactorButton>
      <UpdateBuilds />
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

function UpdateBuilds() {
  const [state, setState] = useState<"idle" | "started" | "busy">("idle");
  return (
    <button
      type="button"
      title="Pull the latest saved builds. This does not run on its own."
      onClick={() => {
        setState("busy");
        void fetch("/api/items/refresh", { method: "POST" })
          .then((res) => res.json())
          .then((body: { started?: boolean }) => setState(body.started ? "started" : "busy"))
          .catch(() => setState("idle"));
      }}
      className="rounded border border-white/10 px-1.5 py-0.5 text-muted hover:text-slate-200"
    >
      {state === "started" ? "updating builds" : state === "busy" ? "update already running" : "update builds"}
    </button>
  );
}

const EXPLAIN_TIMEOUT_MS = 30000;

// An explanation is only valid for the draft it was requested for.
type ExplainState =
  | { draftKey: string; status: "loading" }
  | { draftKey: string; status: "ready"; text: string }
  | { draftKey: string; status: "error" };

function RecRow({
  rec,
  rank,
  heroById,
  draftAllies,
  draftEnemies,
  yourRole,
}: {
  rec: Recommendation;
  rank: number;
  heroById: Map<number, Hero>;
  draftAllies: number[];
  draftEnemies: number[];
  yourRole: number;
}) {
  const hero = heroById.get(rec.heroId);
  const [explain, setExplain] = useState<ExplainState | null>(null);

  if (!hero) return null;

  const draftKey = `${yourRole}|${draftAllies.join(",")}|${draftEnemies.join(",")}`;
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
          yourRole,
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
            <div className="text-accent font-bold text-lg leading-none">
              {rec.totalScore.toFixed(0)}
            </div>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-muted mt-0.5 flex-wrap">
            <Stat label="lane" value={rec.breakdown.laneScore} />
            <Stat label="scale" value={rec.breakdown.scaleScore} />
            <Stat label="impact" value={rec.breakdown.impactScore} />
            <Stat label="counter" value={rec.breakdown.counterScore} />
            <Stat label="synergy" value={rec.breakdown.synergyScore} />
            <Stat label="meta" value={rec.breakdown.metaScore} />
            <button
              onClick={fetchExplanation}
              disabled={current?.status === "loading"}
              className="ml-auto text-[10px] uppercase tracking-wider text-accent/80 hover:text-accent disabled:text-muted px-1.5 py-0.5 rounded border border-accent/20 hover:border-accent/50"
              title="Get a one-sentence reasoning from Claude"
            >
              {current?.status === "loading"
                ? "thinking…"
                : current?.status === "ready"
                  ? "why ✓"
                  : "why?"}
            </button>
          </div>
        </div>
      </div>
      {current?.status === "ready" && (
        <div className="mt-2 pl-9 text-xs text-slate-300 leading-relaxed border-l-2 border-accent/30 ml-3 pl-3">
          {current.text}
        </div>
      )}
      {current?.status === "error" && (
        <div className="mt-2 pl-9 text-xs text-enemy/80">
          Couldn't get an explanation — try again.
        </div>
      )}
      <HeroItems
        heroId={hero.id}
        role={yourRole}
        allies={draftAllies}
        enemies={draftEnemies}
        heroById={heroById}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | null }) {
  if (value == null) {
    return (
      <span className="tabular-nums">
        <span className="text-muted">{label}</span> <span className="text-muted">·</span>
      </span>
    );
  }
  const color =
    value >= 65
      ? "text-ally"
      : value >= 45
        ? "text-slate-300"
        : "text-enemy/80";
  return (
    <span className="tabular-nums">
      <span className="text-muted">{label}</span>{" "}
      <span className={color}>{value.toFixed(0)}</span>
    </span>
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
    </div>
  );
}

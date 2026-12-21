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
              factors={draft.factors}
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
    title: "Can kill, disable, or take a tower when the team is behind. A hero with no note is left out of this part, not scored down.",
  },
  {
    key: "counter",
    label: "counter",
    hint: "edge vs enemy picks",
    title: "How this hero pairs against the enemy picks, from the games, not from who plays the hero. While the enemy carry is hidden, offlane and soft support also count the usual carries.",
  },
  {
    key: "synergy",
    label: "synergy",
    hint: "fits ally team",
    title: "How well this hero's roles fill the gaps in the ally team.",
  },
];

function ScoreLegend({ store }: { store: DraftStore }) {
  const factors = store.draft.factors;
  const poolOn = store.draft.poolOnly === true;
  return (
    <div className="px-4 py-2 border-b border-white/5 text-[10px] text-muted flex items-center gap-2 flex-wrap">
      <span className="text-slate-400">
        Score mixes win rate with lane, scale, and impact. Impact counts disable as well as damage. After a pick it also uses the counter, and after an ally it uses how the hero fits the team. Offlane and soft support also count the usual enemy carry while that carry is still hidden. A miss shows the failed check.
      </span>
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

function clears(breakdown: Recommendation["breakdown"]): boolean {
  return [breakdown.laneScore, breakdown.scaleScore, breakdown.impactScore].every(
    (score) => score == null || score >= 50
  );
}

function failedCheck(breakdown: Recommendation["breakdown"]): string | null {
  const checks: Array<[string, number | null]> = [
    ["lane", breakdown.laneScore],
    ["scale", breakdown.scaleScore],
    ["impact", breakdown.impactScore],
  ];
  const misses = checks.filter(([, score]) => score != null && score < 50);
  if (misses.length === 0) return null;
  misses.sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
  const [label, score] = misses[0];
  return `${label} ${score?.toFixed(0)}`;
}

function missingGames(breakdown: Recommendation["breakdown"]): boolean {
  return (
    breakdown.laneScore === 0 &&
    breakdown.scaleScore === 0 &&
    breakdown.impactScore === 0
  );
}

function scoreLabel(
  totalScore: number,
  winRate: number | null,
  breakdown: Recommendation["breakdown"],
  drafted: boolean
): string {
  if (missingGames(breakdown)) return "no games";
  const miss = failedCheck(breakdown);
  if (miss) return miss;
  if (winRate != null && winRate < 0.5) return `${(winRate * 100).toFixed(0)}%`;
  if (clears(breakdown) && totalScore > 0) return totalScore.toFixed(0);
  if (winRate != null) return `${(winRate * 100).toFixed(0)}%`;
  if (clears(breakdown) && totalScore === 0) return drafted ? "no sample" : "no games";
  return totalScore.toFixed(0);
}

function RecRow({
  rec,
  rank,
  heroById,
  draftAllies,
  draftEnemies,
  yourRole,
  factors,
}: {
  rec: Recommendation;
  rank: number;
  heroById: Map<number, Hero>;
  draftAllies: number[];
  draftEnemies: number[];
  yourRole: number;
  factors: ScoreFactors | undefined;
}) {
  const hero = heroById.get(rec.heroId);
  const [explain, setExplain] = useState<ExplainState | null>(null);
  const lane = yourRole === 0 ? rec.suggestedPosition : yourRole;
  const drafted = draftEnemies.length > 0;
  const roleName = ROLE_NAME[lane] ?? `Pos ${lane}`;
  const headline = scoreLabel(rec.totalScore, rec.winRate, rec.breakdown, drafted);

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
          yourRole: lane,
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
            <div
              className="text-right"
              title={
                drafted
                  ? "Score from the matchup win rate, the counter, lane, scale, impact, and how the hero fits the allies. While the enemy carry is hidden, offlane and soft support also count the usual carries. A miss names the check that failed."
                  : "Score from the role win rate, lane, scale, impact, and how the hero fits the allies. A miss names the check that failed."
              }
            >
              <div
                className={`font-bold text-lg leading-none ${
                  failedCheck(rec.breakdown) || missingGames(rec.breakdown)
                    ? "text-enemy"
                    : "text-accent"
                }`}
              >
                {headline}
              </div>
              <div className="text-[10px] text-muted mt-0.5">
                {roleName}
                {drafted ? " vs picks" : " score"}
              </div>
            </div>
          </div>
          {yourRole === 0 && rec.roleScores && rec.roleScores.length > 0 && (
            <div className="flex items-center gap-1.5 text-[11px] mt-1 flex-wrap">
              {rec.roleScores.map((row) => {
                const label = scoreLabel(row.totalScore, row.winRate, row.breakdown, drafted);
                const best = row.role === rec.suggestedPosition;
                const miss = failedCheck(row.breakdown) != null || missingGames(row.breakdown);
                return (
                  <span
                    key={row.role}
                    className={`rounded px-1.5 py-0.5 tabular-nums ${
                      best
                        ? "bg-accent/20 text-accent"
                        : miss
                          ? "bg-enemy/10 text-enemy/80"
                          : "bg-bg-panel text-slate-300"
                    }`}
                    title={`${ROLE_NAME[row.role] ?? row.role} lane ${row.breakdown.laneScore ?? "-"} scale ${row.breakdown.scaleScore ?? "-"} impact ${row.breakdown.impactScore ?? "-"}`}
                  >
                    {row.role} {ROLE_NAME[row.role]} {label}
                  </span>
                );
              })}
            </div>
          )}
          <div className="flex items-center gap-3 text-[11px] text-muted mt-0.5 flex-wrap">
            <span className="text-muted">{roleName} checks</span>
            <Stat label="lane" value={rec.breakdown.laneScore} />
            <Stat label="scale" value={rec.breakdown.scaleScore} />
            <Stat label="impact" value={rec.breakdown.impactScore} />
            {rec.winRate != null && (
              <span className="tabular-nums">
                <span className="text-muted">wins</span>{" "}
                <span className="text-slate-300">{(rec.winRate * 100).toFixed(0)}%</span>
              </span>
            )}
            {draftEnemies.length > 0 && factors?.counter !== false && (
              <Stat label="counter" value={rec.breakdown.counterScore} />
            )}
            {draftAllies.length > 0 && factors?.synergy !== false && (
              <Stat label="synergy" value={rec.breakdown.synergyScore} />
            )}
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
        role={lane}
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

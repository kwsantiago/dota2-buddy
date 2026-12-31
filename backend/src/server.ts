import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, type IncomingMessage } from "node:http";
import {
  getHeroes,
  getHero,
  getMatchups,
  getHeroMeta,
  getAllies,
  getAnswers,
  getCoach,
  getLanes,
  getDataStatus,
  reloadDynamicData,
} from "./data/loader.js";
import { ITEMS, skillInfo } from "./data/coach.js";
import { OWN_ANSWERS, OWN_BUILDS, OWN_SLOTS } from "./data/own_builds.js";
import { roleGames, roleWinRate } from "./data/hero_shape.js";
import { recommend } from "./engine/recommendation.js";
import { chooseBuild } from "./engine/build_choice.js";
import { fitToDraft } from "./engine/draft_build.js";
import { answersFor, startersFor, type Answer } from "./engine/answers.js";
import { LANE_OPPONENTS, ROLES, likelyEnemies, pickLift } from "./engine/opponents.js";
import { explainPick } from "./engine/reasoning.js";
import { suggestBans } from "./engine/bans.js";
import { getProfile, saveProfile, mergeImport } from "./profile/manager.js";
import { extractFromScreenshot } from "./profile/screenshot.js";
import { detectMode, detectCliBinary } from "./lib/claude.js";
import { isLocalRequest } from "./lib/local_only.js";
import {
  parseDraftState,
  parseExplainRequest,
  parseItemRequest,
  parseImportRows,
  parsePlayerProfile,
  parseScreenshotRequest,
  type ExplainRequest,
} from "./lib/validate.js";
import type {
  ClientToServerMessage,
  DraftState,
  ServerToClientMessage,
} from "./types.js";

const PORT = Number(process.env.PORT ?? 3001);

// Writes to disk and can spawn the Claude CLI, so it stays on loopback.
const HOST = process.env.HOST ?? "127.0.0.1";

const BODY_LIMIT_MB = 25;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const HEARTBEAT_MS = 30_000;

const app = express();

app.use((req, res, next) => {
  if (isLocalRequest(req.headers)) next();
  else res.status(403).json({ error: "Local requests only." });
});

// Only a browser tab served from localhost has any business calling this.
app.use(
  cors({
    origin: [/^https?:\/\/localhost(:\d+)?$/, /^https?:\/\/127\.0\.0\.1(:\d+)?$/],
  })
);
app.use(express.json({ limit: `${BODY_LIMIT_MB}mb` }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    extractionMode: detectMode(),
    cliBinary: detectCliBinary(),
    ...getDataStatus(),
  });
});

app.get("/api/heroes", (_req, res) => {
  res.json(getHeroes());
});

app.get("/api/profile", (_req, res) => {
  res.json(getProfile());
});

app.post("/api/profile", (req, res) => {
  const parsed = parsePlayerProfile(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const profile = saveProfile(parsed.value);
  broadcast({ type: "profile", payload: profile });
  res.json(profile);
});

app.post("/api/recommend", (req, res) => {
  const parsed = parseDraftState(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  res.json(buildRecommendations(parsed.value));
});

app.post("/api/reload", (_req, res) => {
  reloadDynamicData();
  const status = getDataStatus();
  broadcast({ type: "data-status", payload: status });
  res.json({ ok: true, ...status });
});

app.get("/api/bans", (req, res) => {
  const role = Number(req.query.role ?? 0);
  if (!Number.isInteger(role) || role < 0 || role > 5) {
    res.status(400).json({ error: "role must be an integer from 0 to 5" });
    return;
  }
  res.json({
    suggestions: suggestBans({
      heroes: getHeroes(),
      matchups: getMatchups(),
      meta: getHeroMeta(),
      rolePrior: roleGames(),
      roleWinRate,
      buys: getCoach()?.coreBuys,
      proRecords: getCoach()?.records,
      role,
    }),
  });
});

// Step 1 of the import flow: extract heroes from a screenshot. Does NOT
// write anything — the user reviews/edits the result in the UI before
// committing via /api/profile/apply-import.
app.post("/api/profile/extract-screenshot", async (req, res) => {
  const parsed = parseScreenshotRequest(req.body, MAX_IMAGE_BYTES);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  try {
    const result = await extractFromScreenshot(
      parsed.value.image,
      parsed.value.mediaType
    );
    res.json({ result });
  } catch (e) {
    fail(res, "screenshot", "Could not read that screenshot.", e);
  }
});

// Step 2: commit a (possibly edited) list of matched rows to the profile.
app.post("/api/profile/apply-import", (req, res) => {
  const parsed = parseImportRows((req.body as { matched?: unknown })?.matched);
  if (!parsed.ok) {
    res.status(400).json({ error: `matched: ${parsed.error}` });
    return;
  }
  const profile = mergeImport({ matched: parsed.value, unmatched: [] });
  broadcast({ type: "profile", payload: profile });
  res.json({ profile });
});

app.post("/api/opponents", (req, res) => {
  const parsed = parseDraftState(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { yourRole, enemyPicks, allyPicks, bans } = parsed.value;
  const enemies = enemyPicks.flatMap((id) => getHero(id) ?? []);
  const ours = allyPicks.flatMap((id) => getHero(id) ?? []);
  // The ones you lane against come first.
  const lane = LANE_OPPONENTS[yourRole] ?? [];
  res.json(
    likelyEnemies(
      [...lane, ...ROLES.filter((role) => !lane.includes(role))],
      enemies,
      new Set([...enemyPicks, ...allyPicks, ...bans]),
      roleGames(),
      pickLift({ matchups: getMatchups(), allies: getAllies(), meta: getHeroMeta() }, enemies, ours)
    )
  );
});

// How the hero does in this role: at your rank, higher up, and in league games.
function recordFor(heroId: number, role: number) {
  const key = `${heroId}-${role}`;
  const games = roleGames()[role] ?? {};
  const total = Object.values(games).reduce((sum, n) => sum + n, 0);
  const high = getLanes()?.highBuilds?.[key];
  const own = roleWinRate(heroId, role);
  return {
    share: total > 0 ? (games[heroId] ?? 0) / total : 0,
    rank: own ? { games: own.games, rate: own.rate } : null,
    high: high?.wins != null ? { games: high.games, rate: high.wins / high.games } : null,
    // Unknown is not the same as none.
    pro: getCoach()?.records ? (getCoach()?.records[key] ?? { games: 0, wins: 0 }) : null,
  };
}

const HABIT_SHARE = 0.05;

// Items this hero really buys: in league games, or in the core of any ranked build.
function habitOf(heroId: number): Set<string> {
  const league = Object.entries(getCoach()?.buys[heroId] ?? {})
    .filter(([, share]) => share >= HABIT_SHARE)
    .map(([key]) => key);
  const ranked = [getLanes()?.highBuilds, getLanes()?.builds].flatMap((builds) =>
    [1, 2, 3, 4, 5].flatMap(
      (role) => builds?.[`${heroId}-${role}`]?.core.map((row) => row.key) ?? []
    )
  );
  return new Set([...league, ...ranked]);
}

const item = (key: string) => ({ key, label: ITEMS[key]?.label ?? key });
const named = (rows: Answer[]) => rows.map((row) => ({ ...item(row.key), against: row.against }));
const LIKELY_IN_LANE = 0.3;

// What these enemies change in the items, whoever you play. Your guide cannot know this.
app.post("/api/answers", (req, res) => {
  const parsed = parseDraftState(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { enemyPicks, allyPicks, bans, yourRole } = parsed.value;
  const verdicts = getAnswers();
  const any = new Set(Object.keys(ITEMS));
  const { answers, quiet } = answersFor((enemy) => verdicts?.versus[enemy], enemyPicks, any);
  const laners = likelyEnemies(
    LANE_OPPONENTS[yourRole] ?? [],
    enemyPicks.flatMap((id) => getHero(id) ?? []),
    new Set([...enemyPicks, ...allyPicks, ...bans]),
    roleGames()
  ).filter((row) => row.shown && row.chance >= LIKELY_IN_LANE);
  const start = answersFor(
    (enemy) => verdicts?.lane[`${enemy}-${yourRole}`],
    [...new Set(laners.map((row) => row.heroId))],
    startersFor(yourRole)
  );
  res.json({ ready: verdicts != null, answers: named(answers), start: named(start.answers), quiet });
});

// Starting items, timings, skills, and answers to the enemies shown so far.
app.post("/api/coach", (req, res) => {
  const parsed = parseItemRequest(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { heroId, role, enemyHeroIds } = parsed.value;
  const coach = getCoach();
  const build = chooseBuild(heroId, role, {
    own: OWN_BUILDS,
    league: coach?.builds ?? {},
    high: getLanes()?.highBuilds ?? {},
    ranked: getLanes()?.builds ?? {},
  });
  const verdicts = getAnswers();
  const habit = habitOf(heroId);
  const answers = (limit?: number) =>
    answersFor((enemy) => verdicts?.versus[enemy], enemyHeroIds, habit, OWN_ANSWERS[heroId], limit).answers;
  const fitted = fitToDraft(
    build?.core ?? [],
    answers(Infinity),
    enemyHeroIds,
    ITEMS,
    build?.source === "yours"
      ? { answers: OWN_ANSWERS[heroId] ?? {}, slots: OWN_SLOTS[heroId] ?? {} }
      : null
  );
  res.json({
    ready: build != null,
    games: build?.games ?? 0,
    source: build?.source ?? null,
    fromRole: build?.fromRole ?? null,
    start: build?.start.map(item) ?? [],
    afterRunes: build?.afterRunes?.map(item) ?? [],
    startSource: build?.startSource ?? null,
    startRole: build?.startRole ?? null,
    record: recordFor(heroId, role),
    early: build?.early?.map((row) => ({ ...item(row.key), minute: row.minute, copies: row.copies })) ?? [],
    core: fitted.core.map((row) => ({ ...row, ...item(row.key) })),
    consider: named(fitted.consider),
    skills: build?.skills.map(skillInfo) ?? [],
    answers: named(answers()),
  });
});

// Returns a 2-3 sentence explanation of why a hero is good (or bad) in
// the current draft. Cached by (hero, allies, enemies, role).
app.post("/api/explain", async (req, res) => {
  const parsed = parseExplainRequest(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  try {
    const explanation = await explainPick({
      ...parsed.value,
      rankBracket: getProfile().rankBracket,
      facts: factsFor(parsed.value),
    });
    res.json({ explanation });
  } catch (e) {
    fail(res, "explain", "Could not generate an explanation.", e);
  }
});

// Stub for Dota 2 Game State Integration: the payload is rebroadcast, nothing
// parses it yet. GSI_AUTH_TOKEN, when set, must match the token in your .cfg.
app.post("/gsi", (req, res) => {
  const expected = process.env.GSI_AUTH_TOKEN;
  if (expected) {
    const body = req.body as { auth?: { token?: string } } | undefined;
    if (body?.auth?.token !== expected) {
      res.sendStatus(403);
      return;
    }
  }
  broadcast({ type: "draft-state", payload: { gsi: req.body } });
  res.sendStatus(200);
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status =
    err instanceof Error && "status" in err && typeof err.status === "number"
      ? err.status
      : 500;
  if (status === 413) {
    res.status(413).json({ error: `Request body must be under ${BODY_LIMIT_MB}MB.` });
    return;
  }
  if (status === 400) {
    res.status(400).json({ error: "Malformed request body." });
    return;
  }
  console.error("[server] unhandled error:", err);
  res.status(500).json({ error: "Internal server error." });
});

function buildRecommendations(draft: DraftState) {
  return recommend(
    {
      heroes: getHeroes(),
      matchups: getMatchups(),
      meta: getHeroMeta(),
      profile: getProfile(),
      allies: getAllies(),
      rolePrior: roleGames(),
      lanes: getLanes()?.table,
      buys: getCoach()?.coreBuys,
      proRecords: getCoach()?.records,
      highWins: getLanes()?.highBuilds,
      draft,
    },
    0
  );
}

// The numbers on the card, so the explanation argues from them and not against them.
function factsFor(req: ExplainRequest): string[] {
  const rec = buildRecommendations({
    allyPicks: req.allyHeroIds,
    enemyPicks: req.enemyHeroIds,
    bans: req.bans,
    factors: req.factors,
    yourRole: req.yourRole,
    round: 1,
    yourSide: "radiant",
  }).find((row) => row.heroId === req.heroId);
  if (!rec) return [];
  const name = (id: number) => getHero(id)?.localizedName ?? `#${id}`;
  const points = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)} points of win chance`;
  return [
    ...(rec.winRate != null ? [`Wins ${(rec.winRate * 100).toFixed(1)}% of games in this role`] : []),
    ...rec.matchups.map((row) => `Against ${name(row.heroId)}: ${points(row.points)}`),
    ...(rec.laneNet != null
      ? [`Lane against the shown and likely opponents: ${rec.laneNet > 0 ? "+" : ""}${rec.laneNet} net lanes won in 100, compared with the usual for the role`]
      : []),
    ...rec.risks.map((row) => `Not picked yet but dangerous, ${name(row.heroId)}: ${points(row.points)}`),
  ];
}

// Detail to the console; the client never sees paths or upstream errors.
function fail(res: Response, scope: string, message: string, e: unknown) {
  console.error(`[${scope}]`, e instanceof Error ? e.message : e);
  res.status(500).json({ error: message });
}

const httpServer = createServer(app);
const wss = new WebSocketServer({
  server: httpServer,
  path: "/ws",
  verifyClient: ({ req }: { req: IncomingMessage }) => isLocalRequest(req.headers),
});

const clients = new Set<WebSocket>();
const alive = new WeakSet<WebSocket>();

function broadcast(msg: ServerToClientMessage) {
  const json = JSON.stringify(msg);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(json);
    }
  }
}

function send(ws: WebSocket, msg: ServerToClientMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

wss.on("connection", (ws) => {
  clients.add(ws);
  alive.add(ws);

  send(ws, { type: "heroes", payload: getHeroes() });
  send(ws, { type: "profile", payload: getProfile() });
  send(ws, { type: "data-status", payload: getDataStatus() });

  ws.on("pong", () => alive.add(ws));

  ws.on("message", (raw) => {
    let msg: ClientToServerMessage;
    try {
      // `null` and bare values parse fine but have no type to read.
      const parsed: unknown = JSON.parse(raw.toString());
      if (!parsed || typeof parsed !== "object") throw new Error("not a message");
      msg = parsed as ClientToServerMessage;
    } catch {
      send(ws, {
        type: "error",
        payload: { request: null, message: "Malformed message." },
      });
      return;
    }

    // An uncaught throw inside a ws listener takes the whole process down.
    try {
      handleMessage(ws, msg);
    } catch (e) {
      console.error("[ws] handler failed:", e);
      send(ws, {
        type: "error",
        payload: { request: msg.type, message: "Request failed." },
      });
    }
  });

  ws.on("error", (e) => {
    console.error("[ws] socket error:", e.message);
    clients.delete(ws);
  });

  ws.on("close", () => {
    clients.delete(ws);
  });
});

function handleMessage(ws: WebSocket, msg: ClientToServerMessage) {
  switch (msg.type) {
    case "request-recommendations": {
      const parsed = parseDraftState(msg.payload);
      if (!parsed.ok) {
        send(ws, {
          type: "error",
          payload: { request: msg.type, message: parsed.error },
        });
        return;
      }
      send(ws, {
        type: "recommendations",
        payload: buildRecommendations(parsed.value),
      });
      return;
    }
    case "save-profile": {
      const parsed = parsePlayerProfile(msg.payload);
      if (!parsed.ok) {
        send(ws, {
          type: "error",
          payload: { request: msg.type, message: parsed.error },
        });
        return;
      }
      broadcast({ type: "profile", payload: saveProfile(parsed.value) });
      return;
    }
    default:
      return;
  }
}

// Sockets dropped without a close frame would sit in `clients` forever.
const heartbeat = setInterval(() => {
  for (const ws of clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      clients.delete(ws);
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
}, HEARTBEAT_MS);
heartbeat.unref();

// The WebSocket server shares the HTTP server's socket, so it re-emits the
// same listen failures. Those are reported once, below.
const LISTEN_ERRORS = new Set(["EADDRINUSE", "EACCES", "EADDRNOTAVAIL"]);

wss.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code && LISTEN_ERRORS.has(e.code)) return;
  console.error("[ws] server error:", e.message);
});

httpServer.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    console.error(
      `\n  Port ${PORT} is already in use — is dota2-buddy already running?`
    );
    console.error(`  Set PORT in backend/.env to use a different one.\n`);
  } else {
    console.error(`[server] ${e.message}`);
  }
  process.exit(1);
});

httpServer.listen(PORT, HOST, () => {
  const status = getDataStatus();
  const mode = detectMode();
  console.log(`\n  dota2-buddy backend  →  http://${HOST}:${PORT}`);
  console.log(`  WebSocket             →  ws://${HOST}:${PORT}/ws`);
  console.log(
    `  heroes loaded         →  ${status.heroCount} (matchups: ${status.matchupHeroCount}, meta: ${status.metaHeroCount})`
  );
  if (mode === "api") {
    console.log(
      `  screenshot extractor  →  Anthropic API (ANTHROPIC_API_KEY detected)`
    );
  } else {
    console.log(
      `  screenshot extractor  →  Claude Code CLI (Pro/Max subscription)`
    );
    const bin = detectCliBinary();
    if (bin && bin !== "claude") {
      console.log(`  claude binary         →  ${bin}`);
    } else {
      console.log(`  claude binary         →  not found, will try \`claude\` from PATH`);
      // Only worth the wall of path probing when it actually failed.
      detectCliBinary(true);
    }
  }
  if (status.matchupHeroCount === 0) {
    console.log(
      `\n  ⚠  no matchup data — run \`npm run fetch-data\` to populate it.\n`
    );
  } else {
    console.log("");
  }
});

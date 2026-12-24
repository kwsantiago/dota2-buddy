# dota2-buddy

A local draft assistant for Dota 2 Ranked All Pick. Node backend + React frontend in your browser — no game injection, no overlays. Alt-tab to it between draft rounds, or put it on a second monitor.

## Features

- **Draft board** — click heroes to mark picks (left-click ally, right-click enemy, ctrl-click ban). Radiant/Dire side toggle. Round auto-advances from pick counts.
- **Recommendations** for your role (pos 1-5), ranked by the draft: matchups against the enemies shown, matchups against the likely ones still hidden, and team fit, minus points for a weak lane, scaling, or impact. Hero strength is a button, off by default (see [Scoring](#scoring))
- **Lane panel** shows who you will probably lane against, from the enemies shown so far and what people usually play.
- **Watch for** lists common heroes still in the pool who would hurt the pick.
- **Builds** with starting items, core items with timings, skill order, and items for the enemies shown.
- **"Why?" button** — click on any recommendation to get a short Claude-generated explanation of why that hero fits (or doesn't) in this specific draft situation.
- **Pre-queue ban suggestions** for your role: heroes who show up often and hurt the most good picks.
- **Player profile** — hero comfort ratings (1–5 stars, manually or via screenshot import). Claude vision reads your in-game Hero Stats page and extracts heroes + stats. You review and confirm before anything is saved.
- **Hero grid** — all heroes searchable and filterable by attribute (STR/AGI/INT/UNI). Greyed-out heroes are already picked or banned.

## Setup

```bash
npm install

# copy the template and fill in your info
cp backend/.env.example backend/.env
# edit backend/.env and set PLAYER_NAME, PLAYER_RANK, optionally STRATZ_API_KEY

# fetch matchups and builds (about 2 minutes)
npm run fetch-data

# start backend (3001) + frontend (5173)
npm run dev
```

Open <http://localhost:5173>.

Run `npm test` for the engine and data-integrity suite. The data tests validate
whatever is in `backend/data/`, so run `npm run fetch-data` first to get full coverage.

## Data sources

`npm run fetch-data` needs no key and takes about two minutes. It reads OpenDota's public database for:

- about two weeks of ranked Crusader and Archon drafts on the current patch, for matchups and ally pairs
- 90 days of league games, for builds. A build uses the current patch when it has enough games, and says so when it does not.

Run both every few days and after a patch. An open app picks up the new data by itself. After a patch, run `npm update dotaconstants` first, which is how the app learns the patch date and new heroes. A refresh in the first days of a patch keeps the old matchups until there are enough games. `npm run fetch-data -- --builds` refreshes only the builds.

`npm run fetch-shape` refreshes win rates by role, real lane results by opponent, scaling, impact, and starting items at your rank. It takes about a minute and needs `STRATZ_API_KEY` in `backend/.env` ([get one free](https://stratz.com/api)).

Static hero data (names, attributes, abilities) comes from the [`dotaconstants`](https://github.com/odota/dotaconstants) npm package — no network calls, ships with the install.

## Scoring

Most of a hero-vs-hero win rate says nothing about the matchup. Fit it against how
strong the two heroes are generally and you can explain over half of it:

```
winRate(a vs b) ≈ 0.5 + beta * (globalWinRate(a) - globalWinRate(b))
```

So the counter score uses only what is left after that baseline, shrunk toward zero by `games / (games + prior)`. A hero that beats everyone equally gets nothing there and earns its place through hero strength instead.

The parts are win chance points and are simply added. Trained on 1.5 million drafts and tested on later ones, hero strength and counters each earned a weight of about 1. Against five known enemies they move one hero's chance by a similar amount.

- **Hero strength** is off by default. It is a real part of winning, but it is the same in every draft, so it puts the same heroes on top.
- **Hidden enemies** count by chance: how often each hero is played in the open position, adjusted for bans and for who gets picked with and against the heroes shown. With hero strength on, only the change from the usual opponents counts, since a role win rate already includes them.
- **Lane** uses real lane results against the enemies you will probably face. A bad laner loses points everywhere, a good one gains them only against opponents it beats. It weighs a little more than the data asks for, on purpose, to favor strong laning.
- **Position 3** wants a tank who can start fights, from the kit or with Blink or Harpoon. Only one of the two costs 2 points, neither goes to the bottom.
- **Scaling and impact** only cost points when they are weak.

## Screenshot import

The profile modal lets you import hero stats from in-game screenshots. Two auth options:

| | Anthropic API | Claude Code CLI |
|---|---|---|
| Cost | ~$0.005 per import | Free under Pro/Max subscription |
| Speed | ~2 seconds | ~10 seconds |
| Setup | `ANTHROPIC_API_KEY` in `.env` | Claude Code installed locally |

If neither is available, the import fails with a message saying so and everything else keeps working — just rate heroes manually.

## Project layout

```
backend/
  src/
    server.ts                  Express + WebSocket entry point
    types.ts                   Shared TypeScript interfaces
    lib/
      claude.ts                Shared Claude API/CLI dual-auth helper
      validate.ts              Request validation for every HTTP and WebSocket entry point
    data/
      loader.ts                Loads heroes from dotaconstants + cached JSON
      hero_positions.ts        Curated position map (pos 1-5) for all heroes
    engine/
      recommendation.ts        Scoring: counters, hidden enemies, lane, team
      opponents.ts             Who plays which position, and who is likely still hidden
      lanes.ts                 Real lane results by opponent
      coach.ts                 Builds, and items bought more into an enemy
      calibration.ts           Fits the counter baseline and shrinkage from the cached data
      reasoning.ts             Per-hero "Why?" explanation via Claude
      bans.ts                  Pre-queue ban suggestions for your role
    profile/
      manager.ts               Player profile read/write, env defaults
      screenshot.ts            Screenshot → hero stats extraction
    scripts/
      fetch-data.ts            Ranked drafts and league builds, from OpenDota
  data/                        Generated JSON cache and your profile (gitignored)
  test/                        Engine, ban and data-integrity tests (vitest)

frontend/
  src/
    App.tsx                    Layout shell
    hooks/useDraftStore.ts     WebSocket-backed state + auto-round-advance
    components/
      DraftBoard.tsx           Ally/enemy slots, Radiant/Dire toggle, round indicator
      HeroGrid.tsx             Searchable, attribute-filtered hero pool
      Recommendations.tsx      Top-N picks with score breakdown + Why? button
      ProfileModal.tsx         Profile editor + screenshot import with review step
      BanSuggestionsModal.tsx  Pre-queue ban suggestions
      HeroPortrait.tsx         Hero icon (Steam CDN)
```

## Configuration

All config lives in `backend/.env` (gitignored). See `backend/.env.example` for the template.

| Variable | Required | Description |
|---|---|---|
| `PLAYER_NAME` | Yes | Your display name |
| `PLAYER_RANK` | Yes | `herald` through `immortal` |
| `PLAYER_MMR` | No | Your MMR number |
| `PLAYER_FRIEND_ID` | No | Dota 2 friend ID |
| `PLAYER_PREFERRED_ROLES` | No | Comma-separated, e.g. `2,3` |
| `STRATZ_API_KEY` | No | Needed for `npm run fetch-shape` |
| `ANTHROPIC_API_KEY` | No | Enables fast screenshot extraction |
| `CLAUDE_CLI_PATH` | No | Override for Claude Code binary path |
| `PORT` | No | Backend port (default 3001) |
| `HOST` | No | Bind address (default `127.0.0.1`) |
| `GSI_AUTH_TOKEN` | No | Token required on `/gsi` posts, matching your Dota `.cfg` (stub endpoint) |

## Tech

| | |
|---|---|
| Backend | Node 20 or 22+, Express, ws, TypeScript (ESM) |
| Frontend | React 18, Vite 6, Tailwind 3, TypeScript |
| AI | Anthropic Claude (SDK or local CLI) |
| Data | dotaconstants, Stratz GraphQL, OpenDota REST |
| Tests | vitest |

## Future

- **GSI integration** — Dota 2 Game State Integration can POST live game state to a local endpoint. The `/gsi` handler here is a stub that accepts and rebroadcasts; nothing parses it yet. Note that a player client exposes only your own player and hero, not the enemy draft, so this can cover draft-phase detection and match results but not enemy picks.
- **Score overlay on hero grid** — show recommendation scores directly on hero portraits so you can scan all 127 at a glance instead of just the top 8.
- **Draft history** — save past drafts and outcomes to track what works.
- **Sound alerts** — notification when draft phase changes (for alt-tabbers).
- **Electron wrapper** — standalone `.exe` with tray icon and global hotkeys.

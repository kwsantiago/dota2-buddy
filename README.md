# dota2-buddy

A local draft assistant for Dota 2 Ranked All Pick. Node backend + React frontend in your browser — no game injection, no overlays. Alt-tab to it between draft rounds, or put it on a second monitor.

## Features

- **Draft board** — click heroes to mark picks (left-click ally, right-click enemy, ctrl-click ban). Radiant/Dire side toggle. Round auto-advances from pick counts.
- **Recommendations** for your role (pos 1-5), ranked by the draft: matchups against the enemies shown and the likely ones still hidden, then laning, scaling, impact, and team fit. Win rate has a small say. Each card also shows how often the hero is played and wins in the role, at your rank, at Divine and Immortal, and in pro games.
- **Likely enemies** shows the odds for each of their five positions, your lane first, from the enemies shown so far, the bans, and what people usually play. Add enemies in the order they appear: teams show supports first, so an early Lion is read as a support more than a late one.
- **Watch for** lists common heroes still in the pool who would hurt the pick.
- **Items into this draft**, on top: what pros buy more into the enemies shown, with both rates, or that nothing changes and how many games say so. Each of the top picks also says which of them it builds, and when its lane calls for another Bracer.
- **Builds** behind a button, for a hero you have no guide for, with starting items, core items with timings and skill order. The core follows the draft: items your own guide has for an enemy get a slot, items already in the build are outlined, and both name the enemy. Everything else is listed under Consider: items that only league games point to, and items from your guide in a role it has no build for. Hover an item for the rates. Times are left off after an added item. Every hero has a build in every role: your own guide first, then league games on this patch, then Divine and Immortal, then your rank, then the hero's main role. Your own guide for a hero goes in `backend/src/data/own_builds.ts`.
- **"Why?" button** — click on any recommendation to get a short Claude-generated explanation of why that hero fits (or doesn't) in this specific draft situation.
- **Pre-queue ban suggestions** for your role: heroes who show up often and hurt the most good picks.
- **Player profile** — hero comfort ratings (1–5 stars, manually or via screenshot import). Claude vision reads your in-game Hero Stats page and extracts heroes + stats. You review and confirm before anything is saved. Stars only decide who shows up when the **pool** button is on. Your own record never changes the ranking.
- **Hero grid** — all heroes searchable and filterable by attribute (STR/AGI/INT/UNI). Greyed-out heroes are already picked or banned.

## Setup

```bash
npm install

# copy the template and fill in your info
cp backend/.env.example backend/.env
# edit backend/.env: STRATZ_API_KEY is worth adding, the rest is optional

# fetch matchups, builds, and item answers (up to 10 minutes the first time, no key)
npm run fetch-data

# fetch lane results and win rates by role (about a minute, needs STRATZ_API_KEY)
npm run fetch-shape

# start backend (3001) + frontend (5173)
npm run dev
```

Open <http://localhost:5173>.

Without a Stratz key the app still works. Win rates by role come from the copy in the repo, net worth at 10 minutes stands in for lane results, and builds come from league games only, which do not cover every role.

Run `npm test` for the engine and data-integrity suite. The data tests validate
whatever is in `backend/data/`, so run both fetch commands first to get full coverage.

## Data sources

The odds of each enemy hero and how often heroes are played come from Archon ranked All Pick. Win rates and lane results are from Crusader and Archon games, whatever `PLAYER_RANK` says. To use another bracket, change `ARCHON` in `backend/src/data/stratz.ts` and `CRUSADER_ARCHON` in `backend/src/data/stratz.ts` and `backend/src/scripts/fetch-shape.ts`.

`npm run fetch-data` needs no key. It takes up to 10 minutes when it also redoes the year of league lanes, and less otherwise, because OpenDota limits requests per minute. It reads OpenDota's public database for:

- about two weeks of ranked drafts from Crusader to Immortal on the current patch, for matchups and ally pairs. What a matchup adds came out the same at every rank, and all ranks together predicted held-out Archon games better than Archon and Crusader alone.
- 90 days of league games, for builds
- a year of league lanes, about 100,000, for what to buy into each enemy. This part is redone every two weeks, or with `npm run fetch-data -- --answers`.

`npm run fetch-data -- --builds` refreshes only the builds.

`npm run fetch-shape` reads the last full week, or the week so far right after a patch, which can still hold some games from before it. It refreshes win rates by role, real lane results by opponent, scaling, impact, and starting items, item timings, and skill order, both at your rank and at Divine and Immortal. Stratz only says when each skill is first taken and maxed, so the order is worked out from that. It takes about a minute and needs `STRATZ_API_KEY` in `backend/.env` ([get one free](https://stratz.com/api)).

Run both about once a week. An open app picks up the new data by itself, and warns you when either one is a week old.

After a patch, run `npm update dotaconstants` first, which is how the app learns the patch date and new heroes. A refresh in the first days of a patch keeps the old matchups until there are enough games.

Static hero data (names, attributes, abilities) comes from the [`dotaconstants`](https://github.com/odota/dotaconstants) npm package — no network calls, ships with the install.

## Scoring

Most of a hero-vs-hero win rate says nothing about the matchup. Fit it against how
strong the two heroes are generally and you can explain over half of it:

```
winRate(a vs b) ≈ 0.5 + beta * (globalWinRate(a) - globalWinRate(b))
```

So the counter score uses only what is left after that baseline, shrunk toward zero by `games / (games + prior)`. A hero that beats everyone equally gets nothing there.

In a backtest on held-out drafts, matchups and hero strength each predicted wins about as well as the other. The picker does not weigh them that way. It is built to answer the draft, so these are choices, in order of pull:

- **Matchups** count in full, in measured win chance points.
- **Laning, scaling, and impact** reward a strong hero and charge a weak one, up to 2, 1.2, and 1.2 points.
- **Team** counts how well the hero does with each ally shown, measured the same way as a matchup.
- **Win rate** in the role counts at 50% from Divine and Immortal, where heroes are played well, and 30% from your rank, up to 2 points, so it cannot outrank a real counter. A hero with few games is held toward even.

Checked on Archon drafts the matchup tables had not seen, with only both teams' supports visible: offlaners the picker scored in the lowest fifth won 46.3% of 26,000 games, and those in the highest fifth won 56.2%.

- **Hidden enemies** count by chance: how often each hero is played in the open position, adjusted for bans and for who gets picked with and against the heroes shown. Your own pick counts too, since enemies pick into it. Each card says how much of the likely cores is good or bad for the hero.
- **Lane results** are real ones, against the enemies you will probably face.
- **Position 3** brings a tank and an initiator, from the kit or with Blink or Harpoon. A hero with only one of them, like Vengeful Spirit or Phoenix, loses nothing when an ally covers the other. Before that it loses up to 2.5 points, less while a later teammate might still cover it. A carry who is a tank does not count as the team's tank, by how likely that ally is to be the carry, because teams whose only tank was the carry did 0.6 points worse in 1.47 million Crusader and Archon games, about the same as teams with no tank. Teams with nobody who is both won about 1.3 points less in 157,000 ranked games. A hero with neither goes to the bottom, unless pros played it there at least 5 times this patch. Visage does not count as a tank, whatever Dota's tag says, because he took about as little damage as Enigma in his 8 pro offlane games. He pays for both gaps instead of going to the bottom, because he wins on the offlane. Bex & Bogg do not count either, with about 1,540 health at level 18 and negative base armor. Offlane starts leave out Quelling Blade, which 1 in 10 pro offlaners buys, unless most pros on that hero start it.
- **Items into an enemy** are compared with what the same hero buys in the same role and patch otherwise, so an enemy gets no credit for its usual opponents or for a patch. Changes found this way in half the games showed up again in the other half 99.7% of the time. It says what pros do, not that the item caused a win.
- **Rare roles** go under everyone else. A hero counts in a role when it is common there. The offlane also takes less common heroes when it is a real part of how they are played, or when they are both a tank and an initiator.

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
      local_only.ts            Keeps other websites out of the API
    data/
      loader.ts                Loads heroes from dotaconstants + cached JSON
      hero_positions.ts        Curated position map (pos 1-5) for all heroes
      hero_shape.ts            Win rate, scaling, and impact by role
      opendota.ts              Ranked drafts and league games from OpenDota
      stratz.ts                Lane results and ranked builds, from Stratz
      guard.ts                 Refuses a fetch too small to replace good data
      coach.ts                 Item and skill names
      own_builds.ts            Your written guides, used ahead of the data
    engine/
      recommendation.ts        Scoring: counters, hidden enemies, lane, team
      opponents.ts             Who plays which position, and who is likely still hidden
      lanes.ts                 Real lane results by opponent
      role_fit.ts              What position 3 has to bring to this team
      coach.ts                 Builds from league games
      answers.ts               What changes in the items against each enemy
      calibration.ts           Fits the counter baseline and shrinkage from the cached data
      ranked_build.ts          Items and skill order from ranked games
      build_choice.ts          Which build a card shows
      draft_build.ts           Fits that build to the enemies shown
      role_shape.ts            Turns role stats into scores, with lane.ts, scale.ts, rank.ts
      reasoning.ts             Per-hero "Why?" explanation via Claude, given the measured numbers
      bans.ts                  Pre-queue ban suggestions for your role
    profile/
      manager.ts               Player profile read/write, env defaults
      screenshot.ts            Screenshot → hero stats extraction
    scripts/
      fetch-data.ts            Matchups, ally pairs, builds, and item answers
      fetch-shape.ts           Role stats, lane results, and ranked builds
      reload.ts                Hands new data to a running app
  data/                        Generated JSON and your profile (gitignored, except hero_shape.json)
  test/                        Engine, request, and data-integrity tests (vitest)

frontend/
  src/
    App.tsx                    Layout shell
    hooks/useDraftStore.ts     WebSocket-backed state + auto-round-advance
    components/
      DraftBoard.tsx           Ally/enemy slots, Radiant/Dire toggle, round indicator
      HeroGrid.tsx             Searchable, attribute-filtered hero pool
      Recommendations.tsx      Every hero ranked, with score breakdown + Why? button
      LanePanel.tsx            Likely enemies by position
      DraftItemsPanel.tsx      Items into the enemies shown
      ItemBuild.tsx            Items and skills on a card
      ProfileModal.tsx         Profile editor + screenshot import with review step
      BanSuggestionsModal.tsx  Pre-queue ban suggestions
      HeroPortrait.tsx         Hero icon (Steam CDN)
```

## Configuration

All config lives in `backend/.env` (gitignored). See `backend/.env.example` for the template.

The API only answers this machine. Requests from other websites are refused. There is no login, so `HOST` should stay on loopback.

| Variable | Required | Description |
|---|---|---|
| `PLAYER_NAME` | No | Your display name |
| `PLAYER_RANK` | No | `herald` through `immortal`, used by "Why?". Does not change the data |
| `PLAYER_MMR` | No | Your MMR number |
| `PLAYER_FRIEND_ID` | No | Dota 2 friend ID, kept in your profile only |
| `PLAYER_PREFERRED_ROLES` | No | Comma-separated, e.g. `2,3` |
| `STRATZ_API_KEY` | No | Needed for `npm run fetch-shape` |
| `ANTHROPIC_API_KEY` | No | Faster "Why?" and screenshot import than the CLI |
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
- **Score overlay on hero grid** — show recommendation scores directly on hero portraits so you can scan them all at a glance instead of scrolling the list.
- **Draft history** — save past drafts and outcomes to track what works.
- **Sound alerts** — notification when draft phase changes (for alt-tabbers).
- **Electron wrapper** — standalone `.exe` with tray icon and global hotkeys.

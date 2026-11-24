# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

### Development

```bash
# Backend (runs on port 8000)
make backend

# Frontend (runs on port 3000, proxies /api to localhost:8000)
make frontend

# Run all tests
make test

# Backend tests only (uses applyquest_test DB)
make test-backend

# Run a single backend test file
cd backend && .venv/bin/pytest tests/test_gamification.py -v

# Frontend tests
make test-frontend

# Install the pre-commit hook (runs the full `make test` suite before every commit)
make install-hooks
```

Backend tests use the `applyquest_test` Postgres DB (set via `POSTGRES_DB=applyquest_test`); `tests/conftest.py` handles fixtures. `make setup` bootstraps `backend/.venv` and is a prerequisite of the backend/test targets. A `shell.nix` is provided for a reproducible Nix dev environment.

### Database migrations

```bash
cd backend && .venv/bin/alembic upgrade head
cd backend && .venv/bin/alembic revision --autogenerate -m "description"
```

### Backend environment

Settings are defined in `core/config.py` (pydantic `BaseSettings`, loaded from `backend/.env`). Required (no default): `POSTGRES_SERVER`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`. Others have defaults but should be overridden: `SECRET_KEY`, `RESEND_API_KEY`, `SHARE_PASSWORD` (mentor view), `USER_EMAIL` (the single target user), `MENTOR_EMAILS` (comma-separated), `EMAIL_FROM`. `SQLALCHEMY_DATABASE_URI` is derived from the `POSTGRES_*` values if not set explicitly.

## Architecture

### Single-user design

This app is built for a single user (configured via `USER_EMAIL` in settings). The scheduler, streak tracking, and email notifications all target this one user. The `Share` endpoint provides a read-only mentor view authenticated by a simple shared password (`SHARE_PASSWORD`).

### Backend (`backend/app/`)

**FastAPI + SQLAlchemy + PostgreSQL.** All routes live under `/api/v1` (defined in `api/v1/api.py`). JWT-based auth with a 1-week token expiry (`core/security.py`).

Key data flows:
- Every mutating application action goes through `core/gamification.add_points()` which creates a `PointHistory` record and recalculates `user.level` and `user.current_streak` atomically before the caller commits.
- Streak logic uses Berlin timezone (`Europe/Berlin`) and skips weekends/holidays defined in `backend/data/` JSON files (`german_holidays.json`, `kerala_holidays.json`, `leaves.json`). The `core/working_days.py` module handles this.
- Scheduled jobs (APScheduler `BackgroundScheduler`) run in `core/scheduler.py`: daily reminder at 20:00, streak check at 00:05, and a weekly summary on Sunday 19:00 — all Berlin time. There is deliberately no follow-up email.

Models: `User`, `Application` + `ApplicationHistory`, `NetworkContact`, `PointHistory` (in `app/models/`).

**No follow-up tracking.** There was an opt-in follow-up queue; it was removed in October 2026 (columns dropped in migration `c9d0e1f2a3b4`) because it went unused. Don't reintroduce it without asking.

### Frontend (`frontend/src/`)

**React + TypeScript + Tailwind CSS.** Uses `react-router-dom` v7 and `recharts` for analytics.

- All API calls go through `services/api.ts`, which manually maps snake_case backend fields to camelCase TypeScript types. There is no auto-transformation library.
- Global state (user, applications, contacts, auth status) lives in `context/AppContext.tsx`. All pages consume this context rather than fetching data independently.
- Two auth modes: regular user (JWT token in `localStorage`) and mentor view (password-based, read-only via the share endpoint).
- The dev server proxies `/api` to `http://localhost:8000` (set in `package.json`).
- **Look:** the Instrument house style (the `instrument-design` skill), adopted November 2026. The palette is a Tailwind theme named by job (`bg-panel`, `text-ink`, `text-arc`, `text-gold`…) over CSS variables in `index.css`, which also holds the component classes (`instrument`, `label`, `stamp`, `btn`, `input`, `verdict`, `dot`, `tag`) and its departures. `rounded-*` is capped at 2px and `shadow-*` is none for every class, in `tailwind.config.js`. Application stages have one colour each, from `utils/statusStyle.ts` (`stageVar`, `stageHex`); `components/common/Marks.tsx` draws a status (`StatusMark`), a 1-5 rating as lit squares (`Priority`) and a `Tag`. Charts and the map take literal colours from `PALETTE` there. `lint.sh` from the skill should pass on `frontend/src`.

### The apply queue (`/queue`)

Drafts (`Shortlisted`) worked through one by one: `pages/Queue.tsx`. Ticking a draft moves it Shortlisted -> Applied; "Not applying" moves it to the **Not Applying** status: a draft set aside, closed like Rejected and Ghosted but never counted as sent (`stages.is_submitted`), so Rejected means only an employer's no. Both can be undone while the draft is on the page: Applied -> Shortlisted is the usual one-stage step back, and Not Applying -> Shortlisted (or -> Applied) is allowed. Drafts set aside before the status existed (Shortlisted -> Rejected, never Applied) were moved to Not Applying by migration `b0c1d2e3f4a5`; the old Shortlisted -> Rejected path still counts as not sent. Sent and set-aside drafts stay on the page for 14 days after they leave Shortlisted (`utils/queue.ts`).

P(interview) is a Beta-Binomial model of the track record, in `core/odds.py` on the server and mirrored one for one by `utils/odds.ts` in the browser (`tests/test_odds.py` mirrors `odds.test.ts`; change both together). Per segment (effort, role type, fit band): prior Beta(10·p₀, 10·(1−p₀)), posterior α = 10·p₀ + Σw·y, β = 10·(1−p₀) + Σw·f, shown as E[p] with a 90% credible interval. y = 1 for an application that reached an interview; f = 1 for one closed without one, and G(t) for one still waiting t days after sending: the share of positive replies that arrive by then (the reply delays read from history, blended with a t/42 ramp worth 5 observations), so a fresh batch is only part of a "no". w = 0.98^weeks lets old evidence fade. A draft's P is the geometric mean of its three E[p], a ranking heuristic. The fit bands match `outcome_stats` in `mcp_server.py`. The Beta quantile is computed without scipy (continued fraction + bisection); its tests pin scipy's values.

**The regression** (`core/model.py`, `GET /stats/model`): one Bayesian logistic regression over all factors at once, logit p = b₀ + Σ b[group, level] for effort, role type, fit band, cover letter and source (`source_group` folds the free-text sources into LinkedIn / Email / ATS / Company site / Other). Priors: b₀ ~ N(logit p₀, 2²), every level ~ N(0, σ²), with σ picked from (0.25, 0.5, 1, 2) by the Laplace approximation to the marginal likelihood, so the data decides how much to pool. The likelihood reuses odds.py's evidence (y, censoring weight f, decay w). Fitted by Newton's method in pure Python (no numpy on the server; ~0.05 s for 400 applications) and cached until the applications change. A draft's P = σ(μ/√(1 + πs²/8)) with a 90% interval σ(μ ± 1.645 s); `/stats/model` also gives each draft one Thompson draw from a single β ~ N(β̂, H⁻¹). The Queue shows the regression's P and interval for drafts, `predicted_p` for what was sent, and the segment model only where the regression isn't loaded (mentor view); its **Explore** order ranks by the draws, refetched on each click. `predicted_p` is the regression's P when it can be fitted, else the segment model's. The segment model (odds.py) still drives the lucky draw, the explore quest and the summary's `odds` block. `interview_odds` (MCP) adds the regression's coefficients and draft scores. Not mirrored in TypeScript: the browser only reads it.

When a draft moves to Applied, the server stores the P then in `predicted_p` (read-only to clients; older applications stay empty, since a prediction made later would already know the outcome). `odds.calibration` compares those with what happened (n, Σp, Σy, Brier) for settled applications, and `odds.in_flight` sums P(interview | no reply yet) = p(1−G)/(1−pG) over applications still waiting. Both are in the summary's `odds` block and the `interview_odds` MCP tool. The queue times each send, from opening the posting to ticking it (at most 120 minutes), and adds it to `minutes_spent`.

**Batches.** A batch is one scrape -> rank -> apply run, labelled by the scrape date (`2026-11-24`, a letter for a second run that day: `2026-11-19b`). Every draft carries `batch` and `connector` (the portal CLI under ai-job-search's `.agents/skills/` that fetched it, e.g. `stepstone-search`; `job_board_source` stays the original board). The `batch` table (`models/batch.py`, `GET /batches/`, `PUT /batches/{label}`, MCP `tag_batch` and `list_batches`) holds the funnel counts only ai-job-search knows: scraped, ranked, shortlisted, excluded, unreachable. `tag_batch` tags many applications at once and is idempotent; `batch` and `connector` are sync fields (no points, no history). The Queue's batch chips show one batch whenever it was sent (`batchEntries` in `utils/queue.ts`, no 14-day window), with a funnel strip (glossary `batch.funnel`), tier and connector split; each row's tiny stamp ends with `VIA <connector>`. Web-only, like the rest of the queue.

The queue's own fields, written by ai-job-search through `update_application` (sync fields, no points): `salary_ask` (euros a year), `salary_estimated` (the range is an estimate, not the posting's), `heads_up` (one thing to check before sending), and `minutes_spent` (time the application took).

**Friday:** the queue is web-only for now. Quest stays a read-only summary; ticking drafts from Friday is a known to-do, noted in Friday's README too.

### Friday: the summary and the nudges

Friday (Anish's Android app, `~/projects/friday`) shows the search read-only in its Quest section and carries the nudges. Email is off in production; the nudges are the channel.

- **`GET /api/v1/stats/summary`** (`endpoints/stats.py`, built by `core/stats.py`): the runway, applications per week against the pace for an 80% chance, the funnel, reply rates by source / effort / cover letter, the streak, the shortlist waiting, the next interviews and the odds model (`odds`: posteriors, in-flight interviews, calibration). Berlin dates, `core/stages.py` definitions. Friday's gateway reads it with `X-API-Key`.
- **`core/runway.py`** mirrors `frontend/src/utils/runway.ts` one for one, and `tests/test_runway.py` mirrors `runway.test.ts`, as `stages.py` mirrors `stages.ts`. Change both together.
- **Nudges** (`core/nudges.py` says what, `core/friday.py` sends them as NATS `notify.<FRIDAY_USER>`, section `applyquest`): 20:00 Berlin on a working day with nothing sent (`job_friday_evening`), Monday 08:30 with last week and the runway (`job_friday_weekly`), and on recording a reply, interview round or offer (`update_status`). Off unless `FRIDAY_NATS_URL` is set; the server unit sets it, the demo's doesn't.

### MCP server (`backend/mcp_server.py`)

An MCP server that lets an AI agent (e.g. Claude with the Gmail connector) reconcile the inbox with tracked applications — find a job, mark it Applied/Rejected, or create it from an email's job details. It is a **thin client over the REST API** (via `httpx`), so all status-transition rules, history, gamification, and notification emails run exactly as in the web UI. Tools: `list_applications`, `find_applications`, `get_application`, `mark_status`, `create_application`, `update_application`, `outcome_stats`, `interview_odds`, `record_interview`, `list_interviews`. Filtering happens in SQL: `find_applications` passes `q`/`job_url` and `list_applications` passes `status` to `GET /applications/`, so the tools never page through the whole table. `outcome_stats` returns compact reply/interview counts grouped by role type, source, effort, fit band and cover letter.

- **Auth:** the server sends `X-API-Key: $APPLYQUEST_API_KEY`. `api/deps.py:get_current_user` accepts this header as an alternative to JWT and resolves it to the single `USER_EMAIL` user (`reusable_oauth2` is `auto_error=False` so a missing token falls through to the key check). An empty `APPLYQUEST_API_KEY` disables key auth entirely.
- **Run:** `APPLYQUEST_API_KEY=… backend/.venv/bin/python backend/mcp_server.py` (reads `APPLYQUEST_API_BASE`, default `http://localhost:8000/api/v1`). Requires the backend to be running.
- **Two transports**, selected by `APPLYQUEST_MCP_TRANSPORT`:
  - `stdio` (default) — a local MCP client spawns the process. The project-scoped `.mcp.json` at the repo root does this; set `APPLYQUEST_API_KEY` in the environment.
  - `streamable-http` — a long-running service on `127.0.0.1:8766` (override with `APPLYQUEST_MCP_HOST`/`_PORT`/`_PATH`), so claude.ai can reach it as a **Custom Connector** at `https://applyquest-mcp.anishsheela.com/mcp` (client id `claude-applyquest`, no secret). Runs `stateless_http` so a restart never strands a client on a dead session id, and enables DNS-rebinding protection with an explicit allow-list — an empty allow-list would 421 every request, so `APPLYQUEST_MCP_PUBLIC_HOST` must name whatever host nginx proxies under. Deployed on the VPS as `systemd.services.applyquest-mcp` in the `nixos-config` repo; that repo owns the unit, vhost and identity provider. It runs from the CI-synced `~/applyquest/backend`, and the GitHub Actions deploy restarts it after the backend, so an MCP change ships with a push to `main`.
- **Auth differs by transport, deliberately.** The HTTP transport requires an OAuth 2.1 bearer token issued by Kanidm, validated locally against its published ES256 key (`backend/mcp_auth.py`); it replaced a secret URL path, which was a credential living in a URL. stdio stays unauthenticated: it is spawned by a local client that already has the machine, and requiring a token there would mean a local run could not start without Kanidm being up. `mcp_auth.py` is duplicated into `grocy-pantry/mcp_auth.py` in `nixos-config`, which serves the other connector — keep the two in step.
- **Wire into Claude:** locally via `.mcp.json`; on claude.ai via the connector URL above. Enable the Gmail connector alongside it, then ask Claude to reconcile applications against recent mail.

### ai-job-search integration

Applications are drafted in the separate `../ai-job-search` workspace (`/apply` writes a tailored CV + cover letter, `/apply-light` retargets a generic CV, `/apply-generic` ships one unchanged). Each records the application here through the MCP connector as **Shortlisted**, with `effort` Full / Light / Generic, `fit_score` (0-100), `role_type` and the prepared file names (`cv_file`, `cover_letter_file`, `research_file` — names only, the documents stay local), plus `archive_dir`, the application's folder under ai-job-search's `documents/applications/` (validated as a bare folder name). It moves to Applied only when actually submitted; that transition resets `applied_date` to the submit day.

- Analytics, the Sankey and `outcome_stats` count only **submitted** applications (`utils/stages.ts:isSubmitted`): drafts still Shortlisted, and drafts skipped straight to Rejected, are left out.
- A `PUT` that writes only these sync fields (`SYNC_FIELDS` in `endpoints/applications.py`) awards no points, so backfills don't inflate the level.
- `/rank` in ai-job-search reads `outcome_stats` to weigh new postings by the track record of similar ones.
- `/gmail-sync` in ai-job-search mirrors approved status changes here, then runs `/interview-watch`, which writes a prep pack (locally, into `archive_dir`) for every application at Replied or an interview stage that has none yet.

### Interviews (`models/interview.py`, `pages/Interviews.tsx`)

`Interview` rows (application, `starts_at`/`ends_at` as timezone-aware timestamps, stage, title, meeting link, interviewers, notes) feed the `/interviews` month calendar, the Dashboard's **Next interviews** card and the nav badge (interviews in the next 7 days). Times always carry an offset — the schema rejects naive datetimes — and the frontend shows them in the viewer's timezone. `POST /interviews/` upserts on `calendar_event_id`, so ai-job-search's `/interview-watch` can re-record the same Google Calendar invite after a reschedule without duplicating it (`record_interview` MCP tool). Interviews award no points and never change an application's status.

### Explain: the maths behind each number (`core/glossary.py`, `components/common/Explain.tsx`)

Every number on the Dashboard (Runway, Quest card, level, streak, rates) and the Queue (each draft's P and interval, the expected totals, segment and coefficient tables) opens its maths when pointed at: hover with a mouse, tap on touch, or keyboard focus; Escape or a second tap closes it. The text is the server's: `glossary.build()` writes, per key, a title, the general `formula` lines and the same with this search's numbers (`here`), and the summary carries it as `glossary`. Entries about one row (a draft, a segment, a coefficient, a quest, a reply-rate row) keep `{placeholders}` named in `vars`, filled by the client from that row (`fill()` in Explain.tsx, and in Friday's `quest/Explain.kt`, where a tap opens a dialog). `SummaryContext` fetches `/stats/summary` once for the page (the Quest card reads it too) and again when an application changes; in the mentor view there is none, so values render plain. `tests/test_glossary.py` checks that no server-filled placeholder is left and that the runway entries reproduce the summary's numbers. A new number on either side gets a glossary key, used on both.

### Runway (`utils/runway.ts`, `components/dashboard/RunwayCard.tsx`)

The Dashboard's Runway card works back from `User.search_deadline` (the Chancenkarte window): offer-by = deadline − `paperwork_weeks`, last useful application = offer-by − `hiring_weeks`. It multiplies three stage rates (reply, interview, offer) from submitted applications, each smoothed toward a stated prior (`PRIORS`) so a stage with no successes yet — offers — reads as an assumption rather than zero. Pace is submissions over the last 28 days; live applications add their own chance by stage. Chance of ≥1 offer = 1 − (1 − in-flight)·(1 − p)^n, treating applications as independent; the card says so.

### Firefox Extension (`extension/`)

Plain HTML/CSS/JS, no build step. Manifest V3, Firefox-only (`browser.*` APIs).

**Look:** the popup and settings page share `ui.css`, in the Instrument house style (the `instrument-design` skill), with self-hosted Archivo and IBM Plex Mono in `extension/fonts/`. Priority is five lit squares rather than stars; the stored field is still `priorityStars`.

**Three JS contexts:**
- `background.js` — service worker; the only code that calls the ApplyQuest API. Handles messages: `DO_LOGIN`, `SAVE_JOB`, `GET_SETTINGS`, `CLEAR_AUTH`. All `fetch()` calls go here to avoid page CSP issues.
- `content/` — injected into job pages on load. Six files loaded in order: five site extractors (`linkedin.js`, `indeed.js`, `glassdoor.js`, `xing.js`, `stepstone.js`) each defining a global `extractX()` function, plus `extractor.js` which is the message listener that routes `EXTRACT_JOB` to the right function and responds with `{ success, data }`.
- `popup.js` — toolbar popup UI. On open: queries active tab, sends `EXTRACT_JOB` to content script, populates the form. On submit: sends `SAVE_JOB` to background.

**Auth:** JWT token stored in `browser.storage.local`. Settings page (`settings.html`) handles first-run login. Token expires in 1 week (matching backend); on 401 the popup shows a reconnect prompt.

**To load in Firefox:** `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → select `extension/manifest.json`.

**CORS:** `backend/app/main.py` uses `allow_origin_regex=r"moz-extension://.*"` with `allow_credentials=False` (safe — the app uses Bearer tokens, not cookies).

### Deployment

The frontend deploys via GitHub Actions (nginx serves the static build). See `DEPLOYMENT.md` for server setup, required GitHub secrets, and the nginx config in `nginx/`. `scripts/start-tunnel.sh` exposes a local instance over a Cloudflare tunnel.

**Live production:** `https://applyquest.anishsheela.com` (frontend + the API under `/api/v1`). The older `applyquest.vps.anishsheela.com` host in `DEPLOYMENT.md` no longer resolves — use the bare domain. The access-token (login) endpoint is `POST /api/v1/access-token`.

### Reading production data

There is no committed DB dump and the local `applyquest` DB is usually empty, so inspecting real data means hitting prod read-only. Two ways:

- **API key (single-user):** `curl https://applyquest.anishsheela.com/api/v1/applications/ -H "X-API-Key: $APPLYQUEST_API_KEY"` — same key the MCP server uses (see [MCP server](#mcp-server-backendmcp_serverpy)). The key value must match prod's `APPLYQUEST_API_KEY` env (which can differ from any local value); a mismatch returns `403 Could not validate credentials`. Never commit the key.
- **Share password (read-only mentor view):** `curl -X POST https://applyquest.anishsheela.com/api/v1/share/data -H 'Content-Type: application/json' -d '{"password":"<SHARE_PASSWORD>"}'` — returns the full mentor dataset (applications + history, contacts, user) without needing the API key.
- **SSH (most reliable):** `ssh anish@vps.anishsheela.com`, then `cd ~/applyquest/backend` (its `.env` symlinks to `~/applyquest/.env.prod`). Source `.env` for `POSTGRES_*` and run read-only `psql` queries directly. Note the DB stores enum *names* (`REJECTED`, `PHONE_SCREEN`) while the API serializes the title-case *values* (`Rejected`, `Phone Screen`).

### Points system

- Create application: +2 pts; a user's own edit: +1 (sync fields pay nothing).
- **Sending** (Shortlisted or Not Applying -> Applied): `round(1000·predicted_p)`, at least 1, so points track expected interviews (`core/quest.py`). Keyed to the application (`reference_type` "send"): un-sending (Applied -> Shortlisted) takes them back, and sending again doesn't pay twice.
- **Lucky draw:** each send draws from the Beta posteriors of its three segments; a geometric mean above that of their 95% points pays +50 and pings Friday. Rare by construction.
- **Day target:** the week's target (the runway's pace for 80%) less what was sent before today, over the working days left. Meeting it pays +25 once a day. It replaced the Dashboard's random daily goals; `POST /user/daily-goal-bonus` is left for old clients and nothing calls it.
- **Weekly quests** (fixed from the state at Monday 00:00): send the week's target (+100), 3 sends in the segment with the widest credible interval, skipping Unknown/Unscored (+75), clear the five drafts that had waited longest (+50). Each pays once, as a PointHistory row whose reason names the quest and week. Awarded after every status move (`_award_game` in `endpoints/applications.py`).
- **Streak freezes** (`User.streak_freezes`): one earned every 5th day of streak, at most 2 held; on the next activity after a gap, freezes cover the missed working days if there are enough. The midnight check emails no mentor while a freeze is held. `recalculate_streak.py` doesn't know about freezes.
- Milestones (10/25/50/100 applications) trigger email notifications via Resend API (`core/email.py`).
- Levels: 1 (0 pts) -> 10 "Closer" (12000 pts), defined in `core/gamification.py` (the Dashboard copies the thresholds). A level-up pings Friday.
- The summary's `game` block (today, banked = Σ P(interview | no reply yet), quests) feeds the Dashboard's Quest card and the 12:30 nudge (`nudges.midday`, behind today's target on a working day). `tests/conftest.py` stubs the endpoint's game calls; `tests/test_quest.py` tests them.
- **Friday:** the Quest section shows the game block (today, banked, freezes, next level, quests) and the odds line, parsing both as optional so a summary cached before them still reads.

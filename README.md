# devops-first-project

A multi-user **Journal** web app (sign up, private rich-text journals, search, calendar) used to practise
the DevOps loop: **code → test → containerise → CI → registry → staging → approval → production**,
with a managed PostgreSQL database.

## What's inside

| Path | Purpose |
|---|---|
| `src/app.js` | HTTP server and routes (Node's built-in `http`, no framework) |
| `src/server.js` | Starts the server and shuts down cleanly on `SIGTERM` |
| `src/views.js` | HTML for every screen |
| `src/db.js` | PostgreSQL: migrations, users, sessions, and each user's entries |
| `src/auth.js`, `src/delta.js` | bcrypt + login lockout; Quill Delta checks |
| `src/insights.js` | Streaks, the year heatmap and #tag detection |
| `src/prompts.js` | Daily writing prompts and entry templates (plain data) |
| `src/public/` | CSS and the editor/viewer scripts |
| `test/` | Tests with Node's built-in runner, against a real PostgreSQL |
| `Dockerfile` | Small, non-root image with a health check |
| `docker-compose.yml` | App + PostgreSQL locally with one command |
| `.github/workflows/` | CI (tests, image build, smoke test, publish), deploy (staging → approval → production) and rollback |

## 1. Run it locally

```bash
docker compose up --build    # app + database, open http://localhost:3000
```

Open `/signup` to create an account (as many as you like). For tests, see section 7.

## 2. Run it in a container

Needs Docker (Docker Desktop on Windows, or Docker Engine inside WSL).

```bash
docker compose up --build
curl http://localhost:3000/health
docker compose down
```

## 3. Turn on CI

1. Create an empty repository on GitHub.
2. Push this project to it:
   ```bash
   git remote add origin https://github.com/<you>/devops-first-project.git
   git push -u origin main
   ```
3. Open the **Actions** tab. Every push and pull request now runs the tests and builds the image.

## 4. Run the published image

Every push to `main` publishes the image to GitHub Container Registry with two tags:
`latest` and `sha-<short commit>`.

```bash
docker pull ghcr.io/urvashipbrainerhub/devops-first-project:latest
docker run --rm -p 3000:3000 ghcr.io/urvashipbrainerhub/devops-first-project:latest
curl http://localhost:3000/version   # shows the commit SHA the image was built from
```

## 5. Continuous deployment: staging → production

Every merge to `main` builds **one** image, `ghcr.io/<repo>:sha-<commit>`, and promotes it:

```
publish → deploy-staging (automatic) → deploy-production (waits for your Approve)
```

Both deploys run [`deploy.yml`](.github/workflows/deploy.yml). It calls the environment's
Render deploy hook, then polls `/version` until it reports the commit **and** the expected
`environment`. That way a wrong URL or secret can't silently pass.

| | Staging | Production |
|---|---|---|
| Render service env var | `APP_ENV=staging` | `APP_ENV=production` |
| GitHub environment | `staging` | `production` + **Required reviewers** |
| Secret `RENDER_DEPLOY_HOOK_URL` | staging service's Deploy Hook | production service's Deploy Hook |
| Variable `RENDER_APP_URL` | staging URL (no trailing `/`) | production URL (no trailing `/`) |

Secrets and variables live on each **environment** (Settings → Environments), not at repo level.
The names match, so the same workflow picks the right one.

`/version` shows where you are:

```json
{ "version": "06dee9c…", "environment": "staging" }
```

## 6. Rollback

**Actions → Rollback → Run workflow**, then enter a commit SHA from `main` (short is fine) and pick the environment.
It checks that the image `sha-<commit>` exists in GHCR, then redeploys **that exact image**.
Nothing is rebuilt. Production rollbacks also need approval. The next merge to `main` deploys forward again.

## 7. The Journal app

| Screen | URL | What it does |
|---|---|---|
| Sign up | `/signup` | Anyone can create an account (username unique ignoring capitals, password 12–72 characters, hashed with bcrypt cost 12). At most 5 new accounts per IP per hour; `SIGNUPS=closed` turns it off |
| Sign in | `/login` | Each user signs in to **their own** journal. No password reset |
| Account | `/account` | Change password (signs out your other devices) or delete the account with all its entries |
| Recovery codes | `/account/recovery`, `/recover` | 8 one-time codes, made with your password and shown once (only SHA-256 hashes are stored). "Forgot your password?" on the login page: username + code + new password; the code is used up and every session ends. Wrong codes share the login lockout |
| Journal | `/` | Entries newest first, search in titles and text, 20 per page |
| Entry | `/entries/new`, `/entries/:id`, `…/edit`, `…/delete` | Date and time, title, and a rich-text body (Quill: headings, bold/italic/underline/strike, colours, lists, checklists, quotes, alignment) |
| Calendar | `/calendar` | Month view marking days with entries, coloured by mood; pick a day to read or write |
| Mood + #tags | entry form | Pick 😞🙁😐🙂😄; write `#work` anywhere and it becomes a tag you can filter by (`/?tag=work`) |
| Home extras | `/` | Greeting, writing streak, **today's prompt** (a new question each day), **On this day** (same date in earlier years), tag list |
| Prompts and templates | `/entries/new?prompt=N`, `?template=gratitude` | "Start from" on a new entry: blank, today's prompt (as a quote), or a template (Gratitude, Daily review, Workout). Each keeps its own browser draft |
| Insights | `/insights` | Current/longest streak, words written, a 12-month heatmap, mood over 30 days, top tags |
| Trash | `/trash` | Soft-deleted entries, with Restore |
| Backup | `/export.json` | All of **your** entries (deleted ones too) as a JSON download |

Public JSON endpoints: `/health` (liveness: the process answers), `/ready` (readiness: the database is
reachable and migrated) and `/version` (commit + environment, used by the deploy job).

**Data.** PostgreSQL. Each entry stores `body` (plain text, for search and previews) and `body_rich`
(the Quill Delta JSON), plus a `uuid` id, `deleted_at` (soft delete) and `sync_status`, the same as the
phone app. Entries are shown by rendering the Delta with a read-only Quill, never stored HTML. The server
re-checks every Delta: only text and the toolbar's formats are kept, and `body` is rebuilt from it.
Schema changes are numbered migrations in `src/db.js` that run once, at startup.

**Many users, private journals.** Every entry and session has a `user_id`. All journal queries go through
`db.journal(userId)`, where each SQL statement starts with `user_id = $1`, so a user who guesses another
user's entry id gets a 404 (`test/users.test.js` checks every screen). Deleting a user deletes their
entries and sessions (`ON DELETE CASCADE`). Migration 3 turned the old single owner into the first user,
keeping their entries and password. It is **not backwards compatible**: rolling back to an image from
before it also needs the database restored (Neon → Backup & Restore) to a point before the deploy.

**No third-party requests.** Quill is served from `/vendor/quill/` (out of `node_modules`), and the site
uses system fonts. (`npm audit` reports a low-severity Quill advisory about its HTML *export*;
this app never exports HTML.)

**Security.** Session cookie is HttpOnly, SameSite=Lax, Secure on HTTPS, and expires after 8 hours. The
database stores only a SHA-256 of it, so logging out really ends the session. 5 wrong passwords lock
an IP for 15 minutes. Forms from other sites are refused (Origin check), every value is HTML-escaped, and
a Content-Security-Policy allows scripts only from this site.

### Running it

```powershell
docker compose up --build      # app on http://localhost:3000 + PostgreSQL 17 (data kept in a volume)
```

Tests need PostgreSQL (CI starts one automatically):

```powershell
docker compose up -d db
$env:TEST_DATABASE_URL = "postgres://journal:journal@localhost:5433/journal"
npm test
```

### Environment variables

| Variable | Where | What |
|---|---|---|
| `DATABASE_URL` | Render (secret) | PostgreSQL connection string; a **different database** for staging and production |
| `SIGNUPS` | Render | `closed` stops new accounts (existing users can still sign in). Default: open |
| `APP_TIMEZONE` | Render | Time zone for "now" and "today", e.g. `Asia/Kolkata` (default `UTC`) |
| `APP_ENV` | Render | `staging` or `production` |

## Next steps

- Add linting and a coverage threshold to the pipeline
- Add monitoring that calls `/health`

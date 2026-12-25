# Sentinel DB & Query Trap — Intrusion Detection & Honeypot Platform

Text-based XSS / SQL-injection detection with dynamic risk scoring, separate production and decoy SQLite databases, a **hidden SOC dashboard** with live telemetry, and a decoy workspace that attackers are silently redirected into.

> Teaching/demo platform with production-style deployment and hardening. All data is synthetic; keep real records out of its databases (see [Scope](#scope-and-limits)).

## What's in the box

| Surface | Who sees it | Path (unified mode) |
|---|---|---|
| **Storefront** "Harbor & Pine" (normal catalog search) | Everyone | `/` and `/portal` |
| **Decoy workspace** "Northstar" (honeytoken data) | Only attackers, via redirect | `/data-explorer` (`DECOY_PATH`) |
| **SOC dashboard** "Sentinel" (live alerts, inspector, telemetry) | Signed-in analysts only | `/` once signed in; login at `SOC_PATH` |

Detection pipeline: request text → signature + sensitivity + anomaly scoring (`backend/sentinel_gateway.py`) → safe queries hit the production DB with a bound parameter; flagged queries (risk ≥ 31) are redirected to the decoy, fed dynamic synthetic honeytokens, and logged to the SOC feed.

## Quick start (one command)

Requires Python 3.10+. From the project folder:

```powershell
python run.py
```

That single command starts **all three services at once**, creating `.venv` and installing the dependencies the first time:

| Service | URL | Who it's for |
|---|---|---|
| Sentinel SOC | <http://127.0.0.1:3000/soc-login> | the analyst (dashboard loads after sign-in) |
| Storefront | <http://127.0.0.1:5200/> | the "attacker" / public visitor |
| Honeypot | <http://127.0.0.1:5300/> | decoy workspace; attackers are redirected here automatically |

Analyst login (dev defaults): `admin` / `sentinel_sec_2026`. Try an attack by searching `' OR '1'='1` on the storefront and watch it arrive on the dashboard. Press **Ctrl+C** to stop everything.

```powershell
python run.py --open      # also open the sign-in page and storefront in your browser
python run.py --stop      # stop a previous run
python run.py --unified   # one combined service on http://127.0.0.1:5100 instead of three
```

`start_demo.ps1` / `./start_demo.sh` (and `stop_demo.*`) are thin wrappers around the same launcher. It waits for every health check, shows the log tail if a service fails, stops all three if one crashes, and only stops listeners that identify as this app (it never kills unrelated programs on those ports). Logs go to `data/service-<port>.log` / `.err`. The SQLite databases are created and seeded in `data/` on first run (not tracked by git). Chart.js and the Socket.IO client load from public CDNs.

To run manually instead: `pip install -r requirements.txt`, then `python app.py --port 3000 --role sentinel` (and `--port 5200 --role storefront`, `--port 5300 --role honeypot`).

## Deploy

**Docker (recommended)**

```bash
cp .env.example .env        # set SECRET_KEY, SOC_PASSWORD, SOC_TOKEN
                            # generate: python -c "import secrets; print(secrets.token_urlsafe(32))"
docker compose up -d --build                          # unified service on :5100
docker compose --profile multi-service up -d --build  # 3-port layout (5100/5200/5300)
```

Compose refuses to start until the three secrets are set. SQLite data lives in the `query_data` volume and is seeded on first start. Behind HTTPS set `INSECURE_COOKIES=0` and `TRUST_PROXY=1`; for plain-HTTP local runs keep `INSECURE_COOKIES=1`.

**PaaS:** `render.yaml` is a Render blueprint (Docker, persistent disk, generated secrets). Any container host works: set `PORT`, the secrets, `QUERY_TRAP_ENV=production`, `TRUST_PROXY=1`, and mount a volume at `/app/data`.

**Bare metal (Linux):** `pip install -r requirements.txt && gunicorn -c gunicorn.conf.py wsgi:app`

Notes: keep `WEB_CONCURRENCY=1` (telemetry and Socket.IO state are in-process; scale with threads). Health check: `GET /api/health` (returns only `{"status":"ok"}` to the public). The React app in `frontend-react/` is a separate Vite dev UI (`npm run dev`); the deployed app serves the Flask templates in `frontend/`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `QUERY_TRAP_ENV` | `development` | `production` refuses demo secrets, sets Secure cookies and HSTS over HTTPS |
| `SECRET_KEY` | random per start | Signs session cookies. **Required** in production |
| `SOC_USERNAME` / `SOC_PASSWORD` | `admin` / demo value | Analyst login. Password **required** in production |
| `SOC_TOKEN` | demo value | Bearer/`?token=` auth for scripts and service-to-service telemetry. **Required** in production |
| `SOC_PATH` | `/soc-login` (dev); derived from `SOC_TOKEN` (prod) | Hidden analyst login path (printed once in the production startup log) |
| `DECOY_PATH` | `data-explorer` | Public path attackers are redirected to |
| `SERVICE_ROLE` | by port | `unified`, `sentinel`, `storefront` or `honeypot` |
| `PORT` / `HOST` | `3000`/`127.0.0.1` (app), `5100`/`0.0.0.0` (Docker) | Bind address |
| `ALLOWED_ORIGINS` | local origins | CORS allow-list. Only origins listed explicitly get credentialed CORS and Socket.IO access |
| `TRUST_PROXY` | `0` | Trust `X-Forwarded-*` from one proxy hop (needed for correct client IPs and rate limits) |
| `INSECURE_COOKIES` | `0` | `1` allows non-Secure session cookies for local HTTP in production mode |
| `SENTINEL_URL` / `STOREFRONT_URL` / `HONEYPOT_URL` | derived | Service URLs for the multi-service layout (server-to-server telemetry and redirects) |
| `QUERY_TRAP_DATA` | `data` | SQLite directory (mount a volume) |
| `WEB_CONCURRENCY`, `GUNICORN_THREADS`, `GUNICORN_TIMEOUT`, `LOG_LEVEL` | `1`, `4`, `60`, `info` | Gunicorn tuning |

## Security model

The SOC must stay invisible to attackers while analysts see every alert. This is what the project enforces (each item is covered by tests in `tests/`):

**1. The SOC is hidden, not just locked**
- Without a session, `/api/events`, `/api/db/inspect`, `/api/decoy/synthetic`, the dashboard's JS/CSS, the Socket.IO stream and the telemetry intake all return the **same plain 404** as any unknown URL — no 401, no `WWW-Authenticate` realm, no branding, no credentials in error pages.
- `/` shows the storefront to visitors (unified) or a 404 (dedicated sentinel service). The Socket.IO gate sits at the WSGI layer because Flask-SocketIO answers before Flask's request hooks.
- Analysts sign in at the secret `SOC_PATH`; nothing public links to it. Login is rate-limited (10/min), constant-time compared, rotates the session, and sets `Cache-Control: no-store`. `POST {SOC_PATH}/logout` ends the session.
- `/api/internal/telemetry` requires the SOC token, so nobody can forge events into the feed.

**2. Attackers learn nothing about detection**
- `/api/query` is the public search gateway. Visitors get only `rows` (safe) or a bare `next` link (flagged); risk score, band, route, threat names and messages are returned **only to authenticated analysts**.
- The redirect target is neutral (`/data-explorer?ref=…`); the decoy's API paths (`/api/session`, `/api/records`), static files (`explorer.*`), table names, column names, values and export filenames are scrubbed of canary/decoy/honeypot/synthetic/trap/monitored wording. A test scans every decoy dataset for tells.
- Handoff tokens are random, single-use and expire after 10 minutes; the decoy URL carries only the token, which the page removes from the address bar.
- Public pages expose no service URLs, roles or tool names. `/api/health` is minimal for the public.

**3. Authentication & secrets**
- `QUERY_TRAP_ENV=production` aborts startup on missing, demo or placeholder `SECRET_KEY` / `SOC_PASSWORD` / `SOC_TOKEN`. Compose refuses to start without them. `.env` is git-ignored and excluded from the Docker image.
- Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production. HSTS is added over HTTPS in production.
- Prefer the login form over `?token=` — URLs end up in logs and history. (`Referrer-Policy` keeps the path/query out of cross-site referrers.)

**4. Browser & network hardening**
- Credentialed CORS only for origins you list explicitly; wildcard/unified policies never allow cookies. Socket.IO is same-origin unless an explicit list is set (never `*`).
- Headers on every response: `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy` (`frame-ancestors`, `base-uri`, `object-src`, `form-action`), `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`. Analyst responses are `no-store`.
- Rate limits: 120/min on `/api/query` and the address-bar search, 50/min on decoy endpoints, 10/min on login (per client IP; set `TRUST_PROXY=1` behind a proxy).

**5. Data handling**
- Query text is never executed. Lookups use a fixed `SELECT … LIMIT ?` against a whitelisted table with bound parameters; the storefront search uses only a bound `public_catalog` filter.
- Decoy data is fabricated in memory (honeytokens are never stored in the production DB). Generated `data/*.db` files are not committed.
- Telemetry persistence stores truncated query text (500 chars).

**6. Container & supply chain**
- Image runs as non-root (`uid 1000`), no build tools or curl, Python-based health check, only application code copied in.
- CI (`.github/workflows/ci.yml`) runs the test suite, a Docker build and `pip-audit` on every push/PR.

**Operator checklist before exposing it**
1. Set strong `SECRET_KEY`, `SOC_PASSWORD`, `SOC_TOKEN` (and optionally your own `SOC_PATH`).
2. Serve over HTTPS; set `TRUST_PROXY=1` and `INSECURE_COOKIES=0`.
3. Keep the 3-port **Sentinel service on a private network/VPN** — it has its own port, so the unified deployment is the one that fully hides it behind the storefront.
4. Mount `/app/data` on a volume and restrict access to it.
5. Don't put real records in either database.

## Scope and limits

- Signature matching is illustrative; it does not replace parameterized queries, output encoding, least privilege, or a WAF/IDS. This repo is not a drop-in production proxy.
- Telemetry (the dashboard feed) lives in memory per process; "Clear session" only clears the dashboard's view. Events are also persisted (truncated) to the SQLite file and reloaded on start.
- Hiding covers what the web app exposes. Network-level fingerprints (TLS, timing, open ports) are out of scope, and decoy values such as `shadow_admin` remain suggestive bait.
- A single analyst credential pair is supported; there is no per-user audit trail or MFA. Front it with your SSO/VPN for real use.
- Defaults in dev mode (`/soc-login`, demo password/token) are public knowledge — always run production mode when reachable from a network.

## Changelog (this release)

**Deployment** — fixed Dockerfile (it previously omitted `backend/` and `frontend/`), non-root image, Compose with required secrets and unified / multi-service profiles, `render.yaml`, `.env.example`, CI (tests, Docker build, dependency audit), `TRUST_PROXY`, `/api/health`; removed stale duplicate root `static/` and `templates/` and untracked generated databases.

**Security** — hidden SOC (404 everywhere + secret login path), production secret enforcement, forged-telemetry fix, sanitized public API and handoff payloads, neutral decoy URLs/assets/data, tightened CORS and Socket.IO origins, security headers, rate limits, `no-store` for analyst responses, leaked-credential error page removed.

**Behavior fixes** — the storefront search now works in unified mode and in the 3-port layout (storefront inspects locally and forwards telemetry to Sentinel); `*_URL` env vars are honored for server-to-server telemetry.

**Frontend** — redesigned dashboard readability (larger type, accent cards, live threat toast, animated counters, scroll-aware nav), responsive layout with a mobile slide-over menu, removed fake sparklines, storefront header fixes (`frontend/static/polish.css`, `portal-polish.css`).

## Presentation flow

1. Start the stack (`python run.py` or `docker compose up`). Sign in as the analyst at `/soc-login` and keep the dashboard open.
2. In another browser profile (the "attacker"), open the storefront and search `notebook` — a normal result that stays on the storefront.
3. **Address-bar attack:** open `/?q=' OR '1'='1` or `/?q=SELECT * FROM users` on the storefront. The gateway scores it, records telemetry, and silently redirects the browser to the decoy workspace, which serves dynamic honeytokens (credentials, ledger, cloud keys, hardware inventory tabs).
4. The same payload typed into the storefront search box redirects in-page.
5. On the dashboard, show the live row (signature, risk score, client IP, `[Address Bar GET]` origin, `honeypot` action), the charts and the diversion counter. Point out that the attacker's tab shows no sign of detection.
6. Use **Query inspector** for XSS or destructive SQLi samples; inspector scenarios run fixed demonstration lookups only.

## Demo behavior

- Risk is the capped sum of payload severity (0–40), inferred asset sensitivity (0–40) and syntax/length anomaly (0–20).
- Scores 0–30 use the production demo DB; any flagged score ≥ 31 goes to the decoy.
- The inspector's website/resource context is shown in telemetry (and as text in the decoy); the app never navigates to it.
- The table and risk chart show the latest 100 and 30 events; the distribution counts the current process.

## Integrate with an existing application/database

`sentinel_gateway.py` is the database-agnostic integration point. Install it beside the existing application and call `inspect_and_route()` at the application/API layer before the normal repository call. The gateway does not open connections, alter schemas, migrate data, or require a specific database driver. The existing application supplies callbacks that use its current production repository and a separate honeypot repository; this retains its DB engine, connection pool, transaction handling, and authentication model.

```python
from sentinel_gateway import inspect_and_route

@app.post("/catalog/search")
def catalog_search():
    body = request.get_json()
    search_term = body["search_term"]
    untrusted_text = search_term

    outcome = inspect_and_route(
        untrusted_text,
        asset="public_catalog",
        sensitivity_map={"public_catalog": 10, "customers": 40},
        production_operation=lambda: production_catalog.search(search_term),
        honeypot_operation=lambda: decoy_catalog.search(search_term),
        client_ip=request.remote_addr or "unknown",
        site_context=request.host_url,
        audit=security_audit.write_event,
    )
    if outcome.route == "honeypot":
        return render_template("decoy_results.html", rows=outcome.result), 200
    return jsonify(outcome.result)
```

The repository methods in this example must use parameterized, fixed queries and the application's normal authorization checks. `search_term` is captured by the callbacks as a value; the gateway never passes the raw request string as SQL. The honeypot callback must use an isolated decoy store containing synthetic data. The audit callback can write to the existing SIEM/event pipeline; it runs before the selected DB operation. For API-only deployments, return the decision/event to the host app and let its own frontend perform the redirect so the SOC analyst session remains open.

Before connecting a production route, map each application resource to a sensitivity score (0–40), configure the redirect/decoy experience, use least-privilege production and decoy service identities, protect analyst routes with the existing identity/access controls, and verify log retention and privacy requirements. This repository's three-port Flask app remains a local synthetic demo; it is not itself a production proxy or a substitute for parameterized queries, authorization, output encoding, and database least privilege.

## Testing

```bash
python -m pytest -q          # or: python -m unittest discover -s tests -v
```

51 tests cover gateway detection and scoring, API routes, honeypot handoffs, SOC hiding (`tests/test_stealth.py`), decoy scrubbing, CORS/headers/rate limits and the end-to-end 3-service simulation.

## Project layout

```
backend/        Flask app, gateway (sentinel_gateway.py), decoy data (synthetic_data.py)
frontend/       Jinja templates + static assets (dashboard: app.js/style.css/polish.css; storefront: portal.*; decoy: explorer.*)
frontend-react/ optional Vite/React dashboard (dev only)
run.py          one-command launcher (all three services)
app.py, wsgi.py, gunicorn.conf.py   entry points
scripts/        demo launchers, attack simulator, DB viewer
tests/          pytest/unittest suite
Dockerfile, docker-compose.yml, render.yaml, .github/workflows/ci.yml, .env.example
```

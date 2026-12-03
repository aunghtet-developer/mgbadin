# MGBadin — Project Guide for Developers and AI Agents

> Read this first. It covers what the project is, how it is built, how the 3 sites are isolated on the server, and the exact steps to change code, push and deploy.
> Last updated: 2026-12-03. **Never put passwords, JWT secrets or API keys in this file or in git.**

---

## 1. What the project is
MGBadin is a **3-digit (000–999) lottery bet-collection and risk-management web app**.
- **Collectors** (role `COLLECTOR`) enter bets: typed, pasted, or scanned from paper slips with in-browser OCR.
- **Admins** (role `ADMIN`) manage game phases, number limits, excess ("hot numbers"), adjustments, users, and close a phase with a winning number.
- Payout = **80× stake** on the winning number (used for settlement and "potential payout").

### Reserved bet codes
Besides numbers `000`–`999`, the `bets.number` column holds two special codes (admin-only):
- `ADJ`: manual adjustment entry (can be negative)
- `EXC`: excess adjustment entry

Negative amounts are **reductions** (made from the "reduction" screen). A reduction can never push a number's total below 0 (enforced on the server).

### Bet input notations (frontend parser: `utils/parser.ts`)
`123 500`, `123R 1000` (R = all permutations), `123@500`, `123.200`, `123.10000R5000`, `123/10000R5000`.

---

## 2. Tech stack
| Layer | Tech |
|---|---|
| Frontend | React 19 + Vite 6 + TypeScript, Tailwind via CDN, Tesseract.js (OCR in the browser) |
| Backend | Node.js + Express 4 + TypeScript, Zod validation, JWT (HS256), bcryptjs, helmet, express-rate-limit |
| Database | PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`) |
| Server | Ubuntu 24.04, PM2 (process manager), Nginx (reverse proxy + static files), Let's Encrypt (certbot), UFW firewall |

Naming: camelCase for variables, PascalCase for React components.

---

## 3. Repository layout
```
/                       React app (Vite). App.tsx holds app state and data loading.
├── components/         Screens: BulkEntry, RiskDashboard, ExcessDashboard, PhaseManager, UserManagement, UnitSwitch, ...
├── services/api.ts     All HTTP calls to /api (token in localStorage "auth_token")
├── services/geminiService.ts   Despite the name: Tesseract OCR (no API key needed)
├── utils/parser.ts     Bet text parser
├── utils/unit.ts       ÷100 display-unit helpers (see §9)
├── backend/
│   ├── src/index.ts            Express app (helmet, rate limits, CORS, routes)
│   ├── src/config.ts           Requires JWT_SECRET >= 32 chars, otherwise the server exits
│   ├── src/middleware/auth.ts  Bearer JWT -> loads the user from the DB on every request
│   ├── src/routes/             auth, bets, ledger, phases, risk, scan (unused), users
│   ├── src/lib/prisma.ts       Prisma client (pg adapter)
│   ├── src/db/                 Legacy raw-SQL helpers (migrate.ts) — not used at runtime
│   └── prisma/                 schema.prisma, migrations/, seed.ts
├── deploy/             Server tooling (versioned here, installed on the server):
│   ├── deploy.sh               per-site deploy script  -> /srv/mgbadin/deploy.sh
│   ├── ecosystem.config.cjs    PM2 config for the 3 sites -> /srv/mgbadin/ecosystem.config.cjs
│   ├── backup.sh               nightly DB backup        -> /usr/local/bin/mgbadin-backup
│   └── site.nginx.conf         nginx template (placeholders __DOMAIN__ __SITE__ __PORT__)
├── docker-compose.yml, Dockerfile, nginx.conf   Optional Docker setup (NOT what production uses)
├── GEMINI.md           Short project rules for AI agents
└── docs/PROJECT_GUIDE.md   This file
```

### Database models (`backend/prisma/schema.prisma`)
`User` (role ADMIN|COLLECTOR, `currentSlipId` counter) · `GamePhase` (only one active at a time, `globalLimit`) · `NumberLimit` (per phase+number cap) · `Bet` (`number` CHAR(3), `amount` Decimal(15,2), `betSlipId` groups one submission) · `SettlementLedger` (one per closed phase: totalIn/totalOut/netProfit).
Deleting a user or phase **cascades** to its bets and settlement (known risk, see §12).

### API (all under `/api`, Bearer token required except login)
- `auth`: `POST /login` (rate-limited), `POST /register` (admin only), `GET /me`
- `phases`: `GET /`, `GET /active`, `GET /:id`, `POST /` (admin), `POST /:id/close` (admin), `POST /:id/activate` (admin), `PATCH /:id/limit` (admin), `DELETE /:id` (admin)
- `bets`: `GET /phase/:id`, `/phase/:id/aggregated`, `/phase/:id/my`, `POST /`, `POST /bulk`, `PATCH /:id` (admin), `DELETE /:id` (admin)
- `risk`: `GET /phase/:id`, `/phase/:id/excess`, `GET /limits/:phaseId`, `POST /limits`, `POST /limits/bulk` (admin)
- `ledger` (admin): `GET /`, `/summary`, `/phase/:phaseId`
- `users`: admin CRUD; `GET /:id/history` (own history or admin)
- `scan`: Gemini image scan; **unused**, the frontend uses browser OCR.

Server-side bet rules (`routes/bets.ts`): amounts are non-zero integers (|x| ≤ 100,000,000); `ADJ`/`EXC` are admin-only; phase must be active and not settled; reductions cannot exceed the current total of that number; settled-phase bets cannot be edited or deleted.

---

## 4. Production architecture (3 isolated sites on ONE server)

Server: DigitalOcean droplet `138.68.72.134` (Ubuntu 24.04, **1 vCPU / 1 GB RAM + 2 GB swap**). Login: `ssh root@138.68.72.134` with the SSH key `~/.ssh/id_ed25519` (password login is disabled).

| | Site 1 | Site 2 | Site 3 |
|---|---|---|---|
| Domain | `mgbadin.top` | `2.mgbadin.top` | `3.mgbadin.top` |
| Git branch | `site1` | `site2` | `site3` |
| Server dir | `/srv/mgbadin/site1` | `/srv/mgbadin/site2` | `/srv/mgbadin/site3` |
| Linux user | `mgb1` | `mgb2` | `mgb3` |
| PM2 process | `mgbadin-site1` | `mgbadin-site2` | `mgbadin-site3` |
| Backend port (127.0.0.1) | 3001 | 3002 | 3003 |
| Database | `mgbadin_site1` | `mgbadin_site2` | `mgbadin_site3` |
| DB role | `mgb_site1` | `mgb_site2` | `mgb_site3` |
| App title | `MgBaDin` | `MgBaDin(2)` | `MgBaDin(3)` |

```mermaid
flowchart TD
  U1[mgbadin.top] & U2[2.mgbadin.top] & U3[3.mgbadin.top] --> NGX["Nginx :443 (only public web entry)"]
  NGX -->|"static files"| FE["/srv/mgbadin/siteN/dist"]
  NGX -->|"/api"| B["backend 127.0.0.1:300N (PM2, linux user mgbN)"]
  B -->|"role mgb_siteN"| DB[("PostgreSQL db mgbadin_siteN")]
```

### Isolation guarantees (keep them true!)
- Users, bets and settings live in **separate databases**. A site's DB role can connect **only** to its own database (`CONNECT` revoked from `PUBLIC` on all databases).
- Each site has its **own `JWT_SECRET`**, so a token from one site is invalid on the others.
- Each site runs as its **own Linux user**; `siteN/backend/.env` is `chmod 600` and owned by that user, so the other sites cannot read it.
- Backends bind to `127.0.0.1` (`HOST`), CORS in production allows only the site's own domain (`CORS_ORIGIN`).
- UFW allows **only ports 22 (rate-limited), 80, 443**. PostgreSQL listens on localhost only.

### Files on the server
```
/srv/mgbadin/
├── repo.git/                 bare git repo = git remote "server" (receives pushes)
├── site1|site2|site3/        working checkouts (owned by mgb1/2/3). backend/.env holds secrets.
├── deploy.sh                 deploy script
└── ecosystem.config.cjs      PM2 config
/etc/nginx/sites-available/{mgbadin,mgbadin2,mgbadin3}   rendered from deploy/site.nginx.conf
/var/log/mgbadin/             deploy / build / backup / app logs
/var/backups/mgbadin/         nightly DB dumps (14 days)
/root/backups/                one-off backups from the migration (see §10)
```

---

## 5. Git workflow
Remotes: `origin` = `https://github.com/aunghtet-star/mgbadin` (GitHub, needs your credentials) and `server` = `root@138.68.72.134:/srv/mgbadin/repo.git` (no extra login, uses the SSH key).

Branches: `main` (shared code) and one branch per site: `site1`, `site2`, `site3`.

**Shared change (bug fix, new feature for all sites):**
```bash
git switch main
# ...edit, test...
git add <files> && git commit -m "message"
for b in site1 site2 site3; do git switch $b && git merge main; done   # resolve conflicts if any
git switch main
```
**Site-only change:** commit **only** on that site's branch (for example `git switch site2`, edit, commit). Merge `main` into it later as usual.

Rules for agents:
- Do **not** edit code directly on the server. `deploy.sh` runs `git reset --hard origin/<branch>` and would erase it.
- A site branch must always be a superset of `main` (keep merging `main` into the three branches), otherwise the sites drift apart.
- The only intended difference today: site2/site3 `App.tsx` line `const appDisplayName = ...` ("MgBaDin(2)" / "MgBaDin(3)").
- Optionally update GitHub yourself: `git push origin main site1 site2 site3`.

---

## 6. Deploy (step by step)
```bash
# 1. From the project folder on the Mac, push code to the server repo:
git push server main site1 site2 site3

# 2. Make the pushed files readable by the site users, then deploy (one site or all):
ssh root@138.68.72.134 'chmod -R a+rX /srv/mgbadin/repo.git; /srv/mgbadin/deploy.sh site2'
#   use "all" to deploy site1, site2, site3 one after another (stops at the first failure)
```
What `deploy.sh <site>` does, as the site's Linux user (`/srv/mgbadin/siteN`):
1. `git fetch` + `git reset --hard origin/<siteN>` (the server never keeps local edits)
2. `npm ci` + `npm run build` → **frontend** into `siteN/dist` (Nginx serves it immediately)
3. in `backend/`: `npm ci`, `prisma generate`, **`prisma migrate deploy`** (that site's own DB), `npm run build`
4. `pm2 reload mgbadin-siteN`, then waits up to 40 s for `http://127.0.0.1:300N/health`; prints `✅ siteN healthy` or `❌`.

### Practical notes (learned the hard way)
- **A deploy takes about 4 minutes per site** (1 vCPU / 1 GB RAM), so `all` ≈ 10–12 minutes. For long runs start it in the background: `nohup /srv/mgbadin/deploy.sh all > /var/log/mgbadin/deploy-all.log 2>&1 &` and poll with `grep -E "commit:|✅|❌|rror" /var/log/mgbadin/deploy-all.log`.
- **Never start two deploys at once** (they would reset each other's checkout).
- To detect a running deploy do NOT use `pgrep -f "deploy.sh"` over ssh, because it matches itself; use `ps -eo cmd | grep "[d]eploy.sh"`.
- **UFW rate-limits SSH** (max ~6 new connections per 30 s per IP). When scripting many ssh calls, reuse one connection: `ssh -o ControlMaster=auto -o ControlPath=/tmp/mgb-ssh-%r@%h:%p -o ControlPersist=20m root@138.68.72.134 ...`.
- A frontend-only change still needs the full `deploy.sh` (it is what builds `dist`). Users must hard-reload (Cmd+Shift+R) to see it.
- Docs-only commits don't need a deploy.

### Verify after a deploy
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://2.mgbadin.top/                       # 200
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://2.mgbadin.top/api/auth/login \
  -H 'Content-Type: application/json' -d '{"username":"x","password":"x"}'            # 401 = API alive
ssh root@138.68.72.134 'pm2 ls; tail -n 30 /var/log/mgbadin/site2.err*.log'
```

### Database migrations
- Add a Prisma migration locally (`cd backend && npx prisma migrate dev --name <what>`), commit it on `main`, merge into all site branches, deploy. `deploy.sh` applies it with `prisma migrate deploy` to each site's DB.
- Keep migrations **additive/backwards compatible**: the old backend keeps running for a few seconds while the new schema is applied.
- Site2's DB was originally created without Prisma; its migration history was **baselined** with `prisma migrate resolve --applied 20260107073425_init`. Site3's DB was recreated fresh by migrations (users and the game phase were copied over).

### Environment variables (`/srv/mgbadin/siteN/backend/.env`, chmod 600; template: `backend/.env.example`)
`NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=300N`, `DATABASE_URL=postgresql://mgb_siteN:<pw>@127.0.0.1:5432/mgbadin_siteN?schema=public`, `JWT_SECRET` (≥32 chars, **required**), `JWT_EXPIRES_IN=7d`, `CORS_ORIGIN=https://<site domain>`, `GEMINI_API_KEY` (optional, unused).
The frontend reads no secrets; its API base is relative (`/api`).

---

## 7. Operations cheat-sheet
```bash
ssh root@138.68.72.134
pm2 ls                                   # 3 apps: mgbadin-site1/2/3 (run as uid mgb1/2/3)
pm2 logs mgbadin-site2 --lines 100       # or /var/log/mgbadin/site2.{out,err}*.log
pm2 reload /srv/mgbadin/ecosystem.config.cjs --only mgbadin-site2
nginx -t && systemctl reload nginx
sudo -u postgres psql -d mgbadin_site2   # DB shell (superuser only via local postgres account)
ufw status verbose
```
- **PM2 starts on reboot** (`pm2-root` systemd unit). After changing the PM2 set, run `pm2 save`.
- **SSL** is managed by certbot (auto-renew timer). Certificates exist for all 3 domains.
- **Nginx site files** are rendered from `deploy/site.nginx.conf`:
  `sed -e 's/__DOMAIN__/2.mgbadin.top/g' -e 's/__SITE__/site2/g' -e 's/__PORT__/3002/g' deploy/site.nginx.conf`
  It blocks dotfiles (`/.env`, `/.git`), sets security headers, caches `/assets/` for a year and never caches `index.html`.
- **Add a 4th site:** create Linux user `mgb4`, DB role + database `mgbadin_site4` (revoke PUBLIC connect), clone branch `site4` to `/srv/mgbadin/site4`, write its `.env` (own JWT secret, port 3004), add it to `deploy/ecosystem.config.cjs`, `deploy/deploy.sh` maps, render nginx, run certbot for the domain.

### Backups
- **Nightly 03:30**: `/usr/local/bin/mgbadin-backup` (cron `/etc/cron.d/mgbadin-backup`) dumps the 3 DBs to `/var/backups/mgbadin/<db>-YYYYMMDD-HHMM.dump`, keeps 14 days. Log: `/var/log/mgbadin/backup.log`.
- Restore one site: `sudo -u postgres pg_restore --clean --if-exists -d mgbadin_site2 /var/backups/mgbadin/mgbadin_site2-<stamp>.dump`
- ⚠️ Backups are on the **same server**. Copy them off-site now and then (`scp`).

---

## 8. Security posture (what is already in place)
- `JWT_SECRET` required and ≥32 chars; algorithm pinned to HS256; the auth middleware reloads the user from the DB (deleted users / role changes take effect at once).
- `/auth/register` is admin-only. Login limited to 10 failed attempts / 15 min / IP; global API limit 1000 req/min/IP; `helmet`; JSON body limit 1 MB (10 MB only for `/api/scan`).
- No Gemini key in the frontend bundle; no default DB/JWT passwords in compose; `seed.ts` needs `SEED_ADMIN_PASSWORD` (no hardcoded passwords).
- Firewall 22/80/443 only; root SSH key-only. MySQL/PHP were removed from the server.
- The domain was flagged by **Google Safe Browsing (phishing)** on 2026-12-02. Mitigations are deployed (no "Fintech" wording, `noindex`, `robots.txt` disallow all, no external import maps). To clear it: verify the domain in Google Search Console → Security issues → Request review. Keep the login page plain and avoid bank/finance wording.

---

## 9. UI feature: ÷100 display unit
On the hot-numbers page (`ExcessDashboard`) and the risk page (`RiskDashboard`) a switch **÷100** shows amounts divided by 100 (1000 → 10, 50000 → 500, 1150 → 11.5). Off = normal. State is stored in `localStorage` (`amountUnitSmall`). Boxes use the format `000=1000` (no comma, no spaces). **Copy All** also uses `000=1000` and follows the switch. Code: `utils/unit.ts`, `components/UnitSwitch.tsx`. Only the display changes; data, limits and the limit editor stay in real amounts.

---

## 10. Migration history and rollback material (2026-12-03)
The 3 sites were moved from the old layout (`/root/nextjsproject/mgbadin{,2,3}`, PM2 `mgbadin*-backend`, DBs `mgbadin_db_1` / `mgbadin2` / `mgbadin`, DB user `postgres`, running as root) to the isolated layout above.
**Kept for rollback; delete once the new setup has run stably for a few days:**
- old code `/root/nextjsproject/*` and old frontends `/var/www/mgbadin*`
- old databases `mgbadin_db_1`, `mgbadin2`, `mgbadin` (their `PUBLIC` connect was revoked; they still hold the pre-migration data)
- `/root/backups/pre-migration-*`, `/root/backups/*-final-*.dump`, `/root/backups/nginx-*.*` (previous nginx files) and `pm2-dump.pm2`
- copies of these backups are on the developer's Mac.
To roll back one site: restore the previous nginx file from `/root/backups/nginx-<name>.<stamp>`, `nginx -t && systemctl reload nginx`, and start the old app from `/root/nextjsproject/<name>/backend` with PM2 (old `.env` backups: `backend/.env.bak-20261203-083238`).
`/root/switch-site.sh` is the one-off script used for the migration; do not run it again.

---

## 11. Local development
```bash
npm install && npm run dev                     # frontend on :5173, proxies /api -> http://localhost:3001
cd backend && cp .env.example .env             # set DATABASE_URL, JWT_SECRET (>= 32 chars), SEED_ADMIN_PASSWORD
npx prisma migrate dev && npm run db:seed      # create schema and the first admin
npm run dev                                    # API on 127.0.0.1:3001 (tsx watch)
npx tsc --noEmit                               # type-check (run in both root and backend)
```

---

## 12. Known issues / TODO
- `tsc` reports 2 frontend errors: duplicate style key in `components/BulkEntry.tsx` (~line 527) and a role type (`'USER'`) in `components/UserManagement.tsx` (~line 95). The Vite build still passes.
- Default `user` / `user123` accounts were deleted from sites 2 and 3 (2026-12-03). Site 1 had none. Never re-seed with default passwords.
- Collectors can read every collector's bets (needed by the reduction screen). Consider restricting.
- Deleting a user/phase cascades to bets/settlement (needs a migration to soft-delete or restrict).
- Every client polls all phase bets every 5 s (heavy as data grows); `/risk/phase/:id/excess` does one query per limit.
- Money uses `Decimal` in the DB but JS numbers in calculations.
- `backend/src/routes/scan.ts` and `backend/src/db/*` are unused legacy code; `components/AIAssistant.tsx` is empty; the Docker files are not used in production.
- No automated tests or CI.

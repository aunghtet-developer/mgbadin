# Project Context: MGBadin (App 1)

> **Full architecture, git workflow and deploy steps: see [`docs/PROJECT_GUIDE.md`](docs/PROJECT_GUIDE.md). Read it before changing code or deploying.**

## 🏗 Tech Stack
- **Frontend:** React + Vite (Typescript)
- **Backend:** Node.js + Express (Typescript)
- **Database:** PostgreSQL with Prisma ORM
- **Process Manager:** PM2
- **Reverse Proxy:** Nginx

## 🌐 Environment & Networking
- **Main Domain:** mgbadin.top
- **Backend API Port:** 3001
- **Frontend Dev Port:** 5173
- **Database Port:** 5432
- **Internal API Prefix:** `/api` (e.g., https://mgbadin.top/api/auth/login)

## 📁 Folder Structure
- `/`: React application using Vite.
- `/deploy`: server tooling (PM2 ecosystem, deploy.sh, nightly backup, nginx template).
- `/backend`: Express server with Prisma.
- `/backend/src/routes`: Contains auth, bets, ledger, and scan routes.
- `/backend/src/models`: Prisma schema and TypeScript types.

## 🚀 Deployment Rules (3 isolated sites on one server)
| Site | Domain | Git branch | Server dir | Linux user | PM2 process | Port | Database |
|---|---|---|---|---|---|---|---|
| 1 | mgbadin.top | `site1` | `/srv/mgbadin/site1` | `mgb1` | `mgbadin-site1` | 3001 | `mgbadin_site1` (role `mgb_site1`) |
| 2 | 2.mgbadin.top | `site2` | `/srv/mgbadin/site2` | `mgb2` | `mgbadin-site2` | 3002 | `mgbadin_site2` (role `mgb_site2`) |
| 3 | 3.mgbadin.top | `site3` | `/srv/mgbadin/site3` | `mgb3` | `mgbadin-site3` | 3003 | `mgbadin_site3` (role `mgb_site3`) |

- **Shared change:** commit to `main`, then merge `main` into `site1`, `site2`, `site3`.
- **Site-only change:** commit only to that site's branch.
- **Deploy:** `git push server <branch>` then on the server `sudo /srv/mgbadin/deploy.sh site2` (or `all`).
  The server git repo is `root@138.68.72.134:/srv/mgbadin/repo.git` (git remote `server`).
- **Never edit code on the server**: deploy.sh resets each checkout to its branch.
- Secrets live only in `/srv/mgbadin/siteN/backend/.env` (chmod 600, owned by the site user).
- Nginx config: `/etc/nginx/sites-available/mgbadin{,2,3}` (from `deploy/site.nginx.conf`).
- Backend binds to 127.0.0.1; firewall allows only 22/80/443.
- Nightly DB backups at 03:30 → `/var/backups/mgbadin` (14 days).

## 📝 Business Logic Rules
1. **Auth:** All protected routes require a Bearer Token in the header.
2. **Scanning:** The scan route handles high-limit ledger entries.
3. **Naming Convention:** Use camelCase for variables and PascalCase for Components.
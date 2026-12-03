#!/bin/bash
# Deploy one or all MGBadin sites.
#   sudo /srv/mgbadin/deploy.sh site2     # deploy only site2 (branch "site2")
#   sudo /srv/mgbadin/deploy.sh all       # site1, site2, site3 in order; stops at first failure
#
# Per site: fetch its git branch -> install deps -> prisma generate -> migrate its own DB
#           -> build backend + frontend -> reload its PM2 process -> health check.
set -euo pipefail

BASE=/srv/mgbadin
declare -A USERS=([site1]=mgb1 [site2]=mgb2 [site3]=mgb3)
declare -A PORTS=([site1]=3001 [site2]=3002 [site3]=3003)

deploy_site() {
  local site=$1 user=${USERS[$1]} dir=$BASE/$1
  echo "================ Deploying $site (branch $site, user $user) ================"

  sudo -u "$user" -H bash -euo pipefail -c "
    cd '$dir'
    git fetch --quiet origin '$site'
    git reset --hard --quiet 'origin/$site'     # server never keeps local edits
    echo \"commit: \$(git log --oneline -1)\"

    npm ci --no-audit --no-fund --loglevel=error
    npm run build                                 # frontend -> $dir/dist

    cd backend
    npm ci --no-audit --no-fund --loglevel=error
    npx prisma generate >/dev/null
    npx prisma migrate deploy                     # uses DATABASE_URL from backend/.env
    npm run build                                 # backend -> backend/dist
  "

  pm2 reload "$BASE/ecosystem.config.cjs" --only "mgbadin-$site" --update-env >/dev/null
  local ok=0
  for i in $(seq 1 40); do curl -fsS -m 2 "http://127.0.0.1:${PORTS[$site]}/health" >/dev/null 2>&1 && { ok=1; break; }; sleep 1; done
  if [ "$ok" = 1 ]; then
    echo "✅ $site healthy"
  else
    echo "❌ $site failed health check — see /var/log/mgbadin/$site.err.log"
    exit 1
  fi
}

target=${1:-}
case "$target" in
  site1|site2|site3) deploy_site "$target" ;;
  all) for s in site1 site2 site3; do deploy_site "$s"; done ;;
  *) echo "Usage: $0 site1|site2|site3|all"; exit 1 ;;
esac
pm2 save >/dev/null

#!/bin/bash
# Nightly PostgreSQL backup for each MGBadin site (installed as /usr/local/bin/mgbadin-backup).
# Keeps 14 days of dumps in /var/backups/mgbadin. Restore one site with:
#   sudo -u postgres pg_restore --clean --if-exists -d mgbadin_site2 /var/backups/mgbadin/mgbadin_site2-YYYYMMDD-HHMM.dump
set -euo pipefail
DIR=/var/backups/mgbadin
KEEP_DAYS=14
mkdir -p "$DIR"; chmod 700 "$DIR"
STAMP=$(date +%Y%m%d-%H%M)

for db in mgbadin_site1 mgbadin_site2 mgbadin_site3; do
  sudo -u postgres pg_dump -Fc "$db" > "$DIR/$db-$STAMP.dump.tmp"
  mv "$DIR/$db-$STAMP.dump.tmp" "$DIR/$db-$STAMP.dump"
done

find "$DIR" -name '*.dump' -mtime +$KEEP_DAYS -delete
echo "$(date -Is) backup ok: $(ls "$DIR" | wc -l) files"

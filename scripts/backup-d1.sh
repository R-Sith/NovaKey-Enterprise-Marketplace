#!/usr/bin/env bash
set -euo pipefail

# Automated Cloudflare D1 encrypted backup export helper.
# Usage: ./scripts/backup-d1.sh [database_name] [output_dir]

DB_NAME="${1:-novakey-db}"
OUT_DIR="${2:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${OUT_DIR}/${DB_NAME}-${TIMESTAMP}.sql"

mkdir -p "${OUT_DIR}"
npx --prefix services/api wrangler d1 export "${DB_NAME}" --remote --output "${OUT_FILE}"
chmod 600 "${OUT_FILE}"
echo "Saved D1 backup to ${OUT_FILE}"

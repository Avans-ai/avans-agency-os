#!/usr/bin/env bash
# Requiere Docker, Node/npm, jq y Chromium de Playwright. Crea una instancia
# distinta por ejecución. Solo copia migraciones versionadas, nunca datos del equipo.
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/../.." && pwd)"
stack="$(mktemp -d "${TMPDIR:-/tmp}/avans-tasks-XXXXXXXX")"
cli=(npx --yes supabase@2.75.0 --workdir "$stack")
cleanup() {
  if [[ -f "$stack/supabase/config.toml" ]]; then
    "${cli[@]}" stop --no-backup >/dev/null || true
  fi
  rm -rf "$stack"
}
trap cleanup EXIT
cd "$root"
"${cli[@]}" init >/dev/null
mkdir -p "$stack/supabase/migrations"
cp supabase/migrations/*.sql "$stack/supabase/migrations/"
# No heredar referencias a un proyecto vinculado o a otra cuenta.
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_SERVICE_ROLE_KEY SUPABASE_SECRET_KEY
"${cli[@]}" start --exclude studio,imgproxy,edge-runtime,logflare,vector,realtime,supavisor,postgres-meta >/dev/null
export AVANS_PILOT_LOCAL_STATUS="$stack/status.json"
"${cli[@]}" status --output json > "$AVANS_PILOT_LOCAL_STATUS"
export NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_URL="$(jq -er .API_URL "$AVANS_PILOT_LOCAL_STATUS")"
case "$NEXT_PUBLIC_SUPABASE_URL" in
  http://127.0.0.1:54321|http://localhost:54321) ;;
  *) echo "El piloto requiere el Supabase local descartable." >&2; exit 1 ;;
esac
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$(jq -er '.PUBLISHABLE_KEY // .ANON_KEY' "$AVANS_PILOT_LOCAL_STATUS")"
export AVANS_AUTH_REQUIRED=true NEXT_TELEMETRY_DISABLED=1
npm run build
npx playwright test --config playwright.tasks-pilot.config.ts

#!/usr/bin/env bash
# Writes a backup of the hosted PetPal database (and, when keys are given,
# its Storage files) into a folder. Read-only on the source: it only runs
# pg_dump, SELECTs and Storage downloads.
#
# What goes in the folder:
#   data.sql      all rows of public, private, auth and storage (restore this)
#   schema.sql    structure of public and private, for reference and diffing
#                 (a restore rebuilds structure from supabase/migrations)
#   manifest.txt  when, which migrations, row count per table (restore checks it)
#   cron.txt      the pg_cron jobs (the migrations recreate them)
#   storage/      Storage files as <bucket>/<path>, when SUPABASE_URL and
#                 SUPABASE_SERVICE_ROLE_KEY are set, listed with their content
#                 type in storage-index.tsv
#
# Vault secrets are deliberately not exported. See docs/DATABASE_BACKUPS.md.
#
# Usage: SUPABASE_DB_URL=postgresql://... backup-db.sh <output-folder>
#        (pg_dump must be version 17 or newer, like the server)
set -euo pipefail

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL to the database connection string}"
out="${1:?Give an output folder}"
mkdir -p "$out"

psql_db() { psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

server_major="$(psql_db -At -c "show server_version_num" | cut -c1-2)"
dump_major="$(pg_dump --version | grep -oE '[0-9]+' | head -1)"
if ((dump_major < server_major)); then
  echo "pg_dump $dump_major is older than the server ($server_major). Install postgresql-client-$server_major." >&2
  exit 1
fi

# Tables Supabase itself manages: the postgres role can read but not write
# them, and a fresh project fills them on its own.
managed=(auth.schema_migrations storage.migrations storage.buckets_vectors storage.vector_indexes)
excluded=()
for t in "${managed[@]}"; do excluded+=(--exclude-table-data="$t"); done
managed_sql="$(printf "'%s'," "${managed[@]}")"
managed_sql="${managed_sql%,}"

echo "Dumping data..."
pg_dump "$SUPABASE_DB_URL" --data-only --no-owner --no-privileges \
  --schema=public --schema=private --schema=auth --schema=storage \
  "${excluded[@]}" --file="$out/data.sql"

echo "Dumping schema (reference)..."
pg_dump "$SUPABASE_DB_URL" --schema-only --no-owner \
  --schema=public --schema=private --file="$out/schema.sql"

echo "Writing manifest..."
{
  echo "# PetPal database backup"
  echo "created_utc: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "server_version: $(psql_db -At -c 'show server_version')"
  echo "database_size: $(psql_db -At -c 'select pg_size_pretty(pg_database_size(current_database()))')"
  echo
  echo "# migrations recorded on the source (name)"
  psql_db -At -c "select name from supabase_migrations.schema_migrations order by version"
  echo
  echo "# rows per table (schema.table|rows), checked by restore-db.sh"
  # Exact counts. The database is small; this stays fast.
  psql_db -At -F'|' -c "
    select format('%I.%I', n.nspname, c.relname),
           (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname in ('public', 'private', 'auth', 'storage')
      and format('%I.%I', n.nspname, c.relname) not in ($managed_sql)
    order by 1"
} > "$out/manifest.txt"

psql_db -A -F'|' -c "select jobname, schedule, active, command from cron.job order by jobname" \
  > "$out/cron.txt" 2>/dev/null || echo "pg_cron not readable" > "$out/cron.txt"

if [[ -n "${SUPABASE_URL:-}" && -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
  echo "Downloading Storage files..."
  count=0
  # bucket_id and name are tab-separated; names never contain tabs or newlines.
  : > "$out/storage-index.tsv"
  while IFS=$'\t' read -r bucket name mimetype; do
    [[ -z "$bucket" ]] && continue
    case "$name" in /* | *..*) echo "Skipping odd path: $bucket/$name" >&2; continue ;; esac
    target="$out/storage/$bucket/$name"
    mkdir -p "$(dirname "$target")"
    encoded="$(jq -rn --arg p "$name" '$p | split("/") | map(@uri) | join("/")')"
    curl -fsS --retry 3 -o "$target" \
      -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
      "${SUPABASE_URL%/}/storage/v1/object/authenticated/$bucket/$encoded"
    printf '%s\t%s\t%s\n' "$bucket" "$name" "$mimetype" >> "$out/storage-index.tsv"
    count=$((count + 1))
  done < <(psql_db -At -F$'\t' -c "select bucket_id, name, coalesce(metadata->>'mimetype', 'application/octet-stream') from storage.objects where name not like '%/.emptyFolderPlaceholder' order by 1, 2")
  echo "storage_files: $count" >> "$out/manifest.txt"
else
  echo "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set: Storage files skipped."
  echo "storage_files: skipped" >> "$out/manifest.txt"
fi

echo "Backup written to $out:"
du -sh "$out"/* | sed 's/^/  /'

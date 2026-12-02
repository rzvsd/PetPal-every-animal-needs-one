#!/usr/bin/env bash
# Loads a backup made by backup-db.sh into a Supabase database whose structure
# is already built from supabase/migrations (run deploy-migrations.sh first).
#
# One transaction: it empties every table the backup has rows for, loads the
# rows with triggers off (session_replication_role = replica), then compares
# row counts with manifest.txt. Any error or mismatch rolls everything back.
# Storage files are uploaded afterwards when TARGET_SUPABASE_URL and
# TARGET_SERVICE_ROLE_KEY are set.
#
# It refuses to write to the live PetPal project unless
# I_UNDERSTAND_THIS_OVERWRITES_LIVE=yes is set. See docs/DATABASE_BACKUPS.md.
#
# Usage: TARGET_DB_URL=postgresql://... restore-db.sh <backup-folder>
set -euo pipefail

: "${TARGET_DB_URL:?Set TARGET_DB_URL to the connection string of the database to restore into}"
src="${1:?Give the backup folder (the one with data.sql and manifest.txt)}"
[[ -f "$src/data.sql" && -f "$src/manifest.txt" ]] || { echo "$src has no data.sql or manifest.txt" >&2; exit 1; }

live_ref="bmqaymzmjlxkttrizseh"
if [[ "$TARGET_DB_URL ${TARGET_SUPABASE_URL:-}" == *"$live_ref"* && "${I_UNDERSTAND_THIS_OVERWRITES_LIVE:-}" != "yes" ]]; then
  echo "The target is the live PetPal project. Every row there would be replaced by the backup." >&2
  echo "Restore into a new project first. To really overwrite live, set I_UNDERSTAND_THIS_OVERWRITES_LIVE=yes." >&2
  exit 1
fi

psql_db() { psql "$TARGET_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

if [[ "$(psql_db -At -c "select to_regclass('public.profiles') is not null")" != "t" ]]; then
  echo "The target has no PetPal tables. Apply the migrations first (deploy-migrations.sh)." >&2
  exit 1
fi

# Tables that data.sql fills, as written in its COPY lines.
mapfile -t tables < <(grep -oE '^COPY [^ (]+' "$src/data.sql" | cut -d' ' -f2 | sort -u)
((${#tables[@]} > 0)) || { echo "data.sql has no rows to load." >&2; exit 1; }
truncate_list="$(IFS=,; echo "${tables[*]}")"

# Expected counts from the manifest, checked inside the transaction.
checks="$(awk -F'|' '/^# rows per table/{on=1; next} on && /^#|^$|^storage_files/{on=0} on && NF==2 {print}' "$src/manifest.txt" |
  while IFS='|' read -r table rows; do
    printf "select case when (select count(*) from %s) <> %s then pg_catalog.format('%%s has %%s rows, backup had %%s', '%s', (select count(*) from %s), %s) end\nunion all\n" \
      "$table" "$rows" "$table" "$table" "$rows"
  done)"
checks="${checks%union all*}"

check_sql="$(cat <<SQL
do \$\$
declare problems text;
begin
  select string_agg(p, E'\n') into problems from ($checks) c(p) where p is not null;
  if problems is not null then
    raise exception 'Row counts differ from the backup, nothing was changed:%', E'\n' || problems;
  end if;
end \$\$;
SQL
)"

echo "Restoring ${#tables[@]} tables from $src ..."
psql_db --single-transaction --output=/dev/null \
  -c "set session_replication_role = replica" \
  -c "truncate $truncate_list cascade" \
  -f "$src/data.sql" \
  -c "set session_replication_role = origin" \
  -c "$check_sql"
echo "Database rows restored and counts match the backup."

failed=0
if [[ -f "$src/storage-index.tsv" ]]; then
  if [[ -n "${TARGET_SUPABASE_URL:-}" && -n "${TARGET_SERVICE_ROLE_KEY:-}" ]]; then
    echo "Uploading Storage files..."
    count=0
    while IFS=$'\t' read -r bucket name mimetype; do
      encoded="$(jq -rn --arg p "$name" '$p | split("/") | map(@uri) | join("/")')"
      if curl -fsS --retry 3 -o /dev/null -X POST \
        -H "Authorization: Bearer $TARGET_SERVICE_ROLE_KEY" -H "apikey: $TARGET_SERVICE_ROLE_KEY" \
        -H "x-upsert: true" -H "content-type: $mimetype" \
        --data-binary @"$src/storage/$bucket/$name" "${TARGET_SUPABASE_URL%/}/storage/v1/object/$bucket/$encoded"; then
        count=$((count + 1))
      else
        echo "  could not upload $bucket/$name" >&2
        failed=$((failed + 1))
      fi
    done < "$src/storage-index.tsv"
    echo "Uploaded $count Storage files, $failed failed."
  else
    echo "Storage files not uploaded: set TARGET_SUPABASE_URL and TARGET_SERVICE_ROLE_KEY to upload them."
  fi
fi

echo "Done. Still to do by hand: Vault secret petpal_project_url, Edge Function secrets, Auth settings (docs/DATABASE_BACKUPS.md)."
((failed == 0))

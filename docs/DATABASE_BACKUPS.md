# Database backups

The hosted project is on the Supabase Free plan, which keeps **no backups**.
The **Backup database** workflow (`.github/workflows/backup-db.yml`) fills
that gap:

- Runs every day at 02:17 UTC (about 04:17 in Romania), and on demand from
  Actions → Backup database → Run workflow.
- Only reads the database. It runs `petpal-supabase/scripts/backup-db.sh`,
  which writes:
  - `data.sql`: every row of `public`, `private`, `auth` (users, password
    hashes, identities, sessions) and `storage` (bucket and file records).
  - `schema.sql`: structure of `public` and `private`, for reference.
  - `manifest.txt`: time, recorded migrations, and the row count of each
    table. The restore checks against it.
  - `cron.txt`: the pg_cron jobs.
  - `storage/` and `storage-index.tsv`: the Storage files themselves
    (animal photos, verification documents), only when the Storage secrets
    below are set.
- Fails if the backup has no users or profiles, so a broken connection never
  passes as a good backup.
- Encrypts everything with `BACKUP_PASSPHRASE` (gpg, AES-256), checks that
  it decrypts, and keeps it as a workflow artifact: 35 days for daily runs,
  90 days for Sunday and manual runs.

GitHub emails you when a scheduled run fails.

## One-time setup

GitHub → repository **Settings → Secrets and variables → Actions → New
repository secret**:

| Secret | Required | Value |
| --- | --- | --- |
| `SUPABASE_DB_URL` | yes, already set | Session pooler URI, see [DEPLOY_DATABASE.md](DEPLOY_DATABASE.md). |
| `BACKUP_PASSPHRASE` | yes | A long random passphrase (for example 6+ random words). **Store it in your password manager too.** Without it no backup can be opened, and GitHub never shows a secret again. |
| `SUPABASE_URL` | for Storage files | `https://bmqaymzmjlxkttrizseh.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | for Storage files | Supabase dashboard → Project Settings → API Keys → the `service_role` key (or a secret key `sb_secret_...`). |

Without the two Storage secrets the database is still backed up; only the
photo and document files are skipped (`storage_files: skipped` in the
manifest).

Then run it once by hand: Actions → **Backup database** → Run workflow, and
check the run is green with an artifact at the bottom of the run page.

## Getting a backup

1. Actions → **Backup database** → open a green run → **Artifacts** →
   download `petpal-db-<date>`. GitHub gives you a zip with one
   `.tar.gz.gpg` file inside.
2. Decrypt and unpack (Linux, macOS, WSL or Git Bash):

   ```sh
   unzip petpal-db-<date>.zip
   gpg -d petpal-db-<date>.tar.gz.gpg | tar -xz   # asks for BACKUP_PASSPHRASE
   ```

   You get a folder `petpal-db-<date>/`. It holds personal data and
   password hashes: keep it off shared drives and delete it when done.

## Restoring

The safe default is to restore into a **new** Supabase project and point
the app at it. `restore-db.sh` refuses to write to the live project unless
you set `I_UNDERSTAND_THIS_OVERWRITES_LIVE=yes`.

You need `psql` 17, `jq` and `curl`.

1. Create a Supabase project (region eu-central-1, Postgres 17).
2. Build the structure from the migrations:

   ```sh
   SUPABASE_DB_URL='<new project session pooler URI>' petpal-supabase/scripts/deploy-migrations.sh
   ```

3. Load the rows and files. One transaction: it empties the tables in the
   backup, loads them with triggers off, then compares every table's row
   count with the manifest. Any error or mismatch changes nothing.

   ```sh
   TARGET_DB_URL='<new project session pooler URI>' \
   TARGET_SUPABASE_URL='https://<new-ref>.supabase.co' \
   TARGET_SERVICE_ROLE_KEY='<new project service_role key>' \
   petpal-supabase/scripts/restore-db.sh petpal-db-<date>
   ```

4. By hand, because these are not in the database or not in the backup:
   - Vault secret for the storage cleanup job, in the SQL editor:
     `select vault.create_secret('https://<new-ref>.supabase.co', 'petpal_project_url');`
     (the migrations already created `storage_cleanup_secret` and the cron jobs).
   - Edge Functions: deploy them and set their secrets again.
   - Auth settings: Site URL and redirect URLs, SMTP, email confirmation,
     rate limits, providers.
   - Point the app and admin at the new project URL and publishable key.
5. Users keep their passwords (the hashes are in the backup) but have to
   sign in again, because the new project signs tokens with new keys.

Rows written after the backup was taken are lost: with one backup a day,
up to 24 hours.

### What was tested

On a local Supabase stack (2026-12-02): backup with users, profiles, animals
and two Storage files (including a path with spaces), files deleted,
database rebuilt from the migrations, restore. Row counts matched, both files
came back byte for byte, a seeded user signed in with their old password. A
tampered manifest made the restore roll back; the live-project guard
refused.

Try a restore into a throwaway project every few months, so the steps are
known to work before they are needed.

## Paid alternative

The Supabase **Pro** plan (about $25/month) adds daily backups kept 7 days,
restorable from the dashboard. The **Point-in-Time Recovery** add-on (from
about $100/month on top, needs a Small compute or larger) restores to any
second, which cuts the loss from up to 24 hours to seconds. Check current
prices at <https://supabase.com/pricing>. This workflow can keep running
next to either as an off-site copy.

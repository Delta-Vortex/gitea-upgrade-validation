# Runbook: Upgrade and Rollback

The procedure that `npm run validate` executes, as commands for a Docker Compose installation with the services `gitea` and `db`. Adapt the names, the database user and the versions. Rehearse it on a copy of the production data first.

**Do not use it for 1.25.0** ([release recommendation](RELEASE-RECOMMENDATION.md)).

## Before the maintenance window

1. Download the new image: `docker pull gitea/gitea:<new version>`.
2. Check that the disk has room for a complete copy of the database and of `/data`.
3. Decide who makes the decision about a rollback, and until when. See the last section.
4. Look for database objects that were not created by Gitea, e.g. views for reports. A view on a changed column stops the migration:

   ```bash
   docker compose exec -T db psql -U gitea -d gitea -c "select viewname from pg_views where schemaname = 'public'"
   ```

## Upgrade

```bash
set -euo pipefail

# 1. Stop Gitea. The database keeps running.
docker compose stop gitea

# 2. Backup: database and files, made while nothing changes them.
mkdir -p backup
docker compose exec -T db pg_dump -U gitea -d gitea --format=custom > backup/database.dump
docker compose run --rm -T --no-deps --user root --entrypoint tar gitea -czf - -C /data . > backup/files.tar.gz
(cd backup && sha256sum database.dump files.tar.gz > SHA256SUMS)

# 3. Change the version in the Compose file, then start. The migration runs by itself.
docker compose up -d gitea
docker compose logs -f gitea
```

If the backup fails, stop there and start the old version again. Nothing was changed yet.

Keep the backup files secret: they contain all code, password hashes and the configuration.

**Checks**

1. `/api/healthz` answers 200 and `/api/v1/version` shows the new version.
2. The log contains no line with `[E]` or `[F]`.
3. `docker compose exec -T --user git gitea gitea doctor check --run check-db-version --run check-db-consistency` reports no problem.
4. Log in, open a private repository, clone and push over HTTP and SSH, clone a wiki over SSH, repeat a workflow run, and trigger a mail.

## If the new version does not start

Do not repair the database during the maintenance window. Start the rollback if one of these happens:

- The log contains a line with `[F]`. Gitea repeats a failed migration ten times, which takes about 35 seconds.
- The container ends.
- The version is not ready after the agreed time.

A failed migration can leave the database **partly migrated**. Then the new version does not start, and the old one refuses the database too (FAIL-02).

## Rollback

The old version does not start on the upgraded database. It stops with "is for a newer Gitea" and leaves the data unchanged (RB-01). Changing the version number in the database is not a solution. **The backup is the only way back.**

```bash
set -euo pipefail
(cd backup && sha256sum -c SHA256SUMS)

# 1. Remove the installation INCLUDING ITS DATA. Copy the volumes first if they may be needed.
docker compose down -v

# 2. Change the version in the Compose file back to the old one. Restore the database.
docker compose up -d --wait db
docker compose exec -T db pg_restore -U gitea -d gitea --exit-on-error --single-transaction < backup/database.dump

# 3. Restore the files.
docker compose run --rm -T --no-deps --user root --entrypoint tar gitea -xzpf - -C /data < backup/files.tar.gz

# 4. Start the old version and repeat the checks.
docker compose up -d gitea
```

`up --wait` needs a health check for `db`, as in [compose.yaml](../compose.yaml).

## Point of no return

A rollback removes everything that was created after the backup (RB-06): pushes, issues, comments, users. Decide about it **before** users return. Afterwards, every hour makes it more expensive.

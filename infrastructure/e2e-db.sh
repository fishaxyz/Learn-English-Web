#!/bin/sh
# The end-to-end tests' own database (english_e2e), beside the CMS's on the same Postgres, so test lessons never
# appear in the CMS.  `prepare`: create it if missing (before the stack starts; the migrate service fills its tables).
# `fill`: once the stack is up, copy the Wiktionary reference data from the CMS database (only if empty), add the
# site with its sample words and lessons (they stay out of the CMS) and invite the test owner, owner@example.test.  Run by `pnpm e2e:stack`.
set -eu
cd "$(dirname "$0")/.."
DB=english_e2e
compose() { docker compose -f infrastructure/docker-compose.yml --env-file .env "$@"; }
# psql inside the postgres container: pg <database> <sql>
pg() { compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$0" -Atc "$1"' "$1" "$2"; }

case "${1:-}" in
  prepare)
    compose up -d --wait postgres
    if [ -z "$(pg postgres "select 1 from pg_database where datname = '$DB'")" ]; then
      pg postgres "create database $DB"
      echo "created the $DB database"
    fi
    ;;
  fill)
    if [ "$(pg "$DB" "select count(*) from dictionary_reference")" = "0" ]; then
      echo "copying the dictionary reference data into $DB…"
      compose exec -T postgres sh -c \
        'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --data-only -t dictionary_reference | psql -q -U "$POSTGRES_USER" -d "$0"' \
        "$DB" >/dev/null
    fi
    APP_DB=$DB compose run --rm -e NODE_ENV=development api node dist/seed.js --samples
    APP_DB=$DB compose run --rm api node dist/invite.js --email owner@example.test --site localhost --role OWNER
    ;;
  *)
    echo "usage: infrastructure/e2e-db.sh prepare|fill" >&2
    exit 2
    ;;
esac

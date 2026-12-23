#!/usr/bin/env bash
# Puts a backup in the place of the database.
#   restore.sh <file in the backup folder> [--replace-all-data]
# The backup goes into a new database first, which then takes the place of the old one: if anything
# fails, the old one is still there as it was.
set -euo pipefail

# Only what matters: not that a database to be dropped is not there.
export PGOPTIONS='--client-min-messages=warning'
readonly NEW="${PGDATABASE}_restore" OLD="${PGDATABASE}_old"

fail() {
  echo "$*" >&2
  exit 1
}
# One value from a database; from the maintenance database unless another is given.
ask() { psql --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 --dbname="${2:-postgres}" --command="$1"; }

name=${1-}
[[ -n $name && $name != -* && $# -le 2 && ${2:---replace-all-data} == --replace-all-data ]] ||
  fail 'Usage: restore.sh <file in the backup folder> [--replace-all-data]'
file=/backups/$(basename "$name")
[[ -f $file ]] || fail "There is no $(basename "$name") in the backup folder."
pg_restore --file=/dev/null "$file" || fail "$file is not a backup that can be read."

# No backup in the middle of this.
exec 9>/tmp/lock
flock 9

# The API may have no connection open right now, and open one the next moment.
if (: </dev/tcp/api/3001) 2>/dev/null || [[ $(ask "select count(*) from pg_stat_activity
  where datname = '$PGDATABASE' and backend_type = 'client backend'") != 0 ]]; then
  fail 'The database is in use. Stop the API first: docker compose stop api'
fi

# The exercises come with the app; everything else belongs to someone.
if [[ ${2-} != --replace-all-data ]]; then
  tables=$(ask "select format('%I.%I', schemaname, tablename) from pg_tables
    where schemaname = 'public' and tablename <> 'exercises'" "$PGDATABASE")
  for table in $tables; do
    [[ $(ask "select exists (select from $table)" "$PGDATABASE") == f ]] ||
      fail "The database has data in $table. Nothing was changed.
To lose everything in it for the backup, add --replace-all-data"
  done
fi

# Left over only if an earlier try was cut off: NEW before it took the place, OLD after it lost it.
ask "drop database if exists $NEW"
ask "drop database if exists $OLD"
trap 'ask "drop database if exists $NEW"' EXIT
ask "create database $NEW"
pg_restore --exit-on-error --no-owner --dbname="$NEW" "$file"
# Both in one transaction.
ask "alter database $PGDATABASE rename to $OLD; alter database $NEW rename to $PGDATABASE"
ask "drop database $OLD"
echo "Restored $(basename "$file"). Start the API again: docker compose start api"

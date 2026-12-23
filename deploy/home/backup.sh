#!/usr/bin/env bash
# Backs the database up into /backups.
#   backup.sh         every night at 03:00, and at once if the last of these was missed
#   backup.sh now     now
#   backup.sh check   fails when the last backup did (the health check)
set -euo pipefail
umask 077
# Names are compared by their characters, not by the rules of a language.
export LC_ALL=C

readonly DIR=/backups
# Deleted are only backups that are older than this and not among the newest so many: after a time
# without backups, or on a new and empty database, the old ones are all there is.
readonly KEEP_DAYS=14 KEEP_NEWEST=14
# Only names made here: other files in the folder are none of our business.
readonly OURS='topgym-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9].dump'
# What the health check is told. Both are gone when the container starts anew.
readonly FAILED=/tmp/backup-failed WAITING=/tmp/backup-waiting

say() { echo "$(date '+%F %T') $*"; }

# The name of a backup made at a moment, given in seconds. Everything about the age of a backup goes
# by its name, which stays the same when the file is copied, and which sorts by time.
name_at() { date -d "@$1" +topgym-%Y%m%d-%H%M%S.dump; }

# The names of our backups, the oldest first. Without those from the future, made while the clock was
# wrong: they say nothing about tonight, and stay until their time has come.
ours() {
  local now
  now=$(name_at "$(date +%s)")
  find "$DIR" -maxdepth 1 -type f -name "$OURS" -printf '%f\n' | sort | while read -r name; do
    [[ $name > $now ]] || echo "$name"
  done
}

# Whether there is one made at this moment or later.
has_since() { [[ ! $(ours | tail -n 1) < $(name_at "$1") ]]; }

# Says f only if the database answers that it has no tables.
has_tables() {
  psql --no-psqlrc --tuples-only --no-align --command="select exists (select from pg_tables where schemaname = 'public')"
}

# Writes one under a name that says it is not finished, reads it back, and gives it its name.
write() {
  local name=$1 part="$DIR/.$1.part"
  # One is left if this was cut off.
  rm -f "$DIR"/.topgym-*.dump.part &&
    pg_dump --format=custom --file="$part" &&
    pg_restore --file=/dev/null "$part" &&
    sync "$part" &&
    mv "$part" "$DIR/$name" && return
  # It may be what fills the disk.
  rm -f "$part"
  return 1
}

delete_old() {
  local limit name
  limit=$(name_at "$(($(date +%s) - KEEP_DAYS * 24 * 60 * 60))")
  ours | head -n "-$KEEP_NEWEST" | while read -r name; do
    if [[ $name < $limit ]]; then
      rm -f "$DIR/$name"
      say "Deleted, too old: $name"
    fi
  done
}

backup() {
  # One at a time, and not while restore.sh is at work.
  exec 9>/tmp/lock
  flock 9
  local name
  name=$(name_at "$(date +%s)")
  if ! write "$name"; then
    touch "$FAILED"
    say "BACKUP FAILED: $name was not made. Older backups are untouched." >&2
    exec 9>&-
    return 1
  fi
  rm -f "$FAILED" "$WAITING"
  say "Backup made: $name ($(stat --format=%s "$DIR/$name") bytes)"
  delete_old
  exec 9>&-
}

# The latest 03:00 as the name of a backup has it. Not by asking for 03:00 of a day, which does not
# exist when summer time starts: three hours ago it was still the day that a time before 03:00
# belongs to.
tonight() { date -d "@$(($(date +%s) - 3 * 60 * 60))" +topgym-%Y%m%d-030000.dump; }

# The API makes the tables when it first starts. Only when that takes long is something wrong.
wait_for_tables() {
  if (($(date +%s) - started < 60 * 60)); then
    [[ -e $WAITING ]] || say 'The database has no tables yet: waiting for the API to make them'
    touch "$WAITING"
    return
  fi
  [[ -e $FAILED ]] || say 'NO BACKUP: the database still has no tables, because the API did not make them' >&2
  rm -f "$WAITING"
  touch "$FAILED"
}

nightly() {
  local started
  started=$(date +%s)
  say "Backing up every night at 03:00 ($(date +%Z)), keeping $KEEP_DAYS days and at least $KEEP_NEWEST backups"
  while true; do
    if [[ $(ours | tail -n 1) < $(tonight) ]]; then
      if [[ $(has_tables) == f ]]; then
        wait_for_tables
        sleep 5
        continue
      fi
      # After a failure again in five minutes: the database may only be starting, too.
      backup || sleep 240
    fi
    sleep 60
  done
}

now() {
  if [[ $(has_tables) == f ]]; then
    say 'No backup: the database has no tables, so there is nothing in it' >&2
    return 1
  fi
  backup
}

check() {
  if [[ -e $FAILED ]]; then
    echo 'The last backup failed; see the log'
    return 1
  fi
  if [[ ! -e $WAITING ]] && ! has_since "$(($(date +%s) - 26 * 60 * 60))"; then
    echo 'There is no backup of the last 26 hours'
    return 1
  fi
}

case "${1-}" in
  '') nightly ;;
  now) now ;;
  check) check ;;
  *)
    echo 'Usage: backup.sh [now|check]' >&2
    exit 1
    ;;
esac

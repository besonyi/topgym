#!/usr/bin/env bash
# Backs the database up into /backups.
#   backup.sh         every night at 03:00, and at once if the last of these was missed
#   backup.sh now     now
#   backup.sh check   fails when the last backup did (the health check)
set -euo pipefail
umask 077

readonly DIR=/backups
readonly KEEP_DAYS=14
# Only names made here: other files in the folder are none of our business.
readonly OURS='topgym-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9].dump'
readonly FAILED=/tmp/backup-failed

say() { echo "$(date '+%F %T') $*"; }

ours() { find "$DIR" -maxdepth 1 -type f -name "$OURS" "$@"; }

# When the newest backup was made, in seconds; 0 without one.
newest() { ours -printf '%T@\n' | sort -n | tail -n 1 | grep -o '^[0-9]*' || echo 0; }

# Writes one under a name that says it is not finished, reads it back, and gives it its name.
write() {
  local name=$1 part="$DIR/.$1.part"
  rm -f "$DIR"/.topgym-*.dump.part &&
    pg_dump --format=custom --file="$part" &&
    pg_restore --file=/dev/null "$part" &&
    sync "$part" &&
    mv "$part" "$DIR/$name"
}

backup() {
  # One at a time, and not while restore.sh is at work.
  exec 9>/tmp/lock
  flock 9
  local name
  name="topgym-$(date +%Y%m%d-%H%M%S).dump"
  if ! write "$name"; then
    touch "$FAILED"
    say "BACKUP FAILED: $name was not made. Older backups are untouched." >&2
    exec 9>&-
    return 1
  fi
  rm -f "$FAILED"
  say "Backup made: $name ($(stat --format=%s "$DIR/$name") bytes)"
  # Only now, and never the new one: there is always a good backup left.
  ours -mmin "+$((KEEP_DAYS * 24 * 60))" ! -name "$name" -print -delete | sed 's/^/Deleted, too old: /'
  exec 9>&-
}

# The day whose night a moment belongs to: one before 03:00 still belongs to the day before. Not by
# asking for 03:00 of a day, which does not exist when summer time starts.
night_of() { date -d "@$(($1 - 3 * 60 * 60))" +%F; }

nightly() {
  say "Backing up every night at 03:00 ($(date +%Z)), keeping $KEEP_DAYS days"
  while true; do
    if [[ $(night_of "$(newest)") < $(night_of "$(date +%s)") ]]; then
      # After a failure again in five minutes: the database may only be starting, too.
      backup || sleep 240
    fi
    sleep 60
  done
}

check() {
  if [[ -e $FAILED ]]; then
    echo 'The last backup failed; see the log'
    return 1
  fi
  if (($(newest) < $(date +%s) - 26 * 60 * 60)); then
    echo 'There is no backup of the last 26 hours'
    return 1
  fi
}

case "${1-}" in
  '') nightly ;;
  now) backup ;;
  check) check ;;
  *)
    echo 'Usage: backup.sh [now|check]' >&2
    exit 1
    ;;
esac

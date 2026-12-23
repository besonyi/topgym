#!/usr/bin/env bash
# Tests backup.sh without a database, on a clock that moves only while the script sleeps:
#   docker run --rm --user 1000:1000 --tmpfs /backups:uid=1000,mode=700,size=256k --tmpfs /tmp:exec \
#     --volume "$PWD/deploy/home:/scripts:ro" postgres:16.16-trixie bash /scripts/backup.test.sh
set -uo pipefail

export FAKE=/tmp/fake
mkdir -p $FAKE/bin
fake() { cat >"$FAKE/bin/$1" && chmod +x "$FAKE/bin/$1"; }

fake date <<'SH'
#!/usr/bin/env bash
[[ $1 == -d ]] && exec /usr/bin/date "$@"
exec /usr/bin/date -d "@$(cat $FAKE/now)" "$@"
SH
# Ends the script once the time of the test is over.
fake sleep <<'SH'
#!/usr/bin/env bash
now=$(($(cat $FAKE/now) + $1 * $(cat $FAKE/speed)))
echo $now >$FAKE/now
((now < $(cat $FAKE/end))) || kill "$PPID"
SH
fake psql <<'SH'
#!/usr/bin/env bash
cat $FAKE/tables
SH
# As many bytes as the test says; fails afterwards if it says so.
fake pg_dump <<'SH'
#!/usr/bin/env bash
for option; do [[ $option == --file=* ]] && file=${option#--file=}; done
head -c "$(cat $FAKE/size)" /dev/zero >"$file" || exit 1
[[ ! -e $FAKE/broken ]]
SH
fake pg_restore <<<'#!/bin/sh'
PATH=$FAKE/bin:$PATH
[[ $(command -v date) == "$FAKE/bin/date" ]] || exit 1

wrong=0
is() {
  if [[ $2 == "$3" ]]; then echo "  ok: $1"; else
    echo "  WRONG: $1: $2, not $3"
    wrong=1
  fi
}
begin() {
  echo "$1"
  chmod 700 /backups
  find /backups -mindepth 1 -delete
  rm -f $FAKE/broken /tmp/backup-*
  echo 100 >$FAKE/size
  echo 1 >$FAKE/speed
  echo t >$FAKE/tables
  /usr/bin/date -d '2026-06-15 12:00' +%s >$FAKE/now
}
backup() { bash /scripts/backup.sh "$@" >$FAKE/log 2>&1; }
# The script as it runs in the container, for so many seconds.
run() {
  echo $(($(cat $FAKE/now) + $1)) >$FAKE/end
  { backup; } 2>/dev/null
}
health() { if backup check; then echo healthy; else echo unhealthy; fi; }
name() { echo "topgym-$(date -d "$(date +%F) 03:00 $*" +%Y%m%d-%H%M%S).dump"; }
# A file as a backup made then has it, by its name and by its own date.
made() {
  local file
  file=/backups/$(name "$@")
  echo x >"$file"
  touch -d "$(date -d "$(date +%F) 03:00 $*" '+%F %T')" "$file"
}
count() { find /backups -name 'topgym-*' | wc -l; }
has() { if [[ -e /backups/$1 ]]; then echo there; else echo gone; fi; }

begin 'Only old backups'
for day in {20..39}; do made "$day days ago"; done
backup now
is 'keeps 14 with the new one' "$(count)" 14
is 'keeps the newest' "$(has "$(name 32 days ago)")" there
is 'deletes the others' "$(has "$(name 33 days ago)")" gone

begin 'A few old backups'
for day in 30 60 90; do made "$day days ago"; done
backup now
is 'keeps them all' "$(count)" 4

begin 'More than 14 that are not old'
for hour in {1..30}; do made "$hour hours ago"; done
made 15 days ago
backup now
is 'deletes only what is old' "$(count)" 31

begin 'Files that were copied, all with the date of today'
for day in {20..39}; do echo x >"/backups/$(name "$day days ago")"; done
echo x >/backups/other.dump
run 60
is 'goes by their names' "$(count)" 14
is 'leaves files of others' "$(has other.dump)" there

begin 'A file from the future'
for day in {1..20}; do made "$day days ago"; done
for day in {1..20}; do made "$day days"; done
is 'is not the backup of last night' "$(health)" unhealthy
run 60
is 'does not keep tonight from being backed up' "$(has topgym-20260615-120000.dump)" there
is 'is healthy after that' "$(health)" healthy
is 'takes no place among the newest, and stays' "$(count)" "$((14 + 20))"

begin 'Three weeks'
# Looks every half hour instead of every minute, which would take long.
echo 30 >$FAKE/speed
run $((21 * 24 * 60 * 60))
is 'has a backup of each of the last 14 days' "$(count)" 15
is 'made in the hour after 03:00' "$(find /backups -name 'topgym-*-03????.dump' | wc -l)" 15

begin 'A dump that breaks off'
for day in {20..39}; do made "$day days ago"; done
touch $FAKE/broken
backup now
is 'fails' $? 1
is 'leaves nothing unfinished' "$(find /backups -name '.*' -type f | wc -l)" 0
is 'deletes no backup' "$(count)" 20
is 'is unhealthy' "$(health)" unhealthy

begin 'A full disk'
for day in {20..39}; do made "$day days ago"; done
echo 1000000 >$FAKE/size
backup now
is 'fails' $? 1
is 'gives the room back' "$(find /backups -name '.*' -type f | wc -l)" 0
is 'deletes no backup' "$(count)" 20
echo 100 >$FAKE/size
backup now
is 'works again with room' "$(health)" healthy

begin 'A folder that cannot be written'
for day in {20..39}; do made "$day days ago"; done
chmod 500 /backups
backup now
is 'fails' $? 1
is 'deletes no backup' "$(count)" 20
is 'is unhealthy' "$(health)" unhealthy

begin 'A database without tables'
echo f >$FAKE/tables
made 30 days ago
run 3000
is 'is not backed up' "$(count)" 1
is 'is no error in the first hour' "$(health)" healthy
run 4000
is 'is one after that' "$(health)" unhealthy
backup now
is 'is refused when asked for' $? 1
is 'is still not backed up' "$(count)" 1
echo t >$FAKE/tables
run 400
is 'is backed up once it has some' "$(count)" 2
is 'is healthy then' "$(health)" healthy

exit $wrong

# TopGYM on a server of your own

Four containers in the Compose project `topgym`: `db` (PostgreSQL), `api`, `web` (Caddy, which serves
the app and passes `/api` on) and `backup`. Only `web` can be reached, from the server itself, at
`127.0.0.1:8096`. Tailscale Serve makes that an HTTPS address for the tailnet; phones keep the screen
awake during a workout only over HTTPS.

The server has no clone of the repository, but a copy of each version it runs:

```
/data/apps/topgym/.env                  your settings and the password of the database
/data/apps/topgym/releases/<commit>/    a version, as it was at that commit
/data/apps/topgym/current               a link to the release in use
/data/apps/topgym-backups/              the backups
```

A new version adds a release and moves the link. It never touches `.env`, the backups, or the
database, which is in the Docker volume `topgym_db`.

Everything goes through the script `topgym` in the current release. It is `docker compose` with the
current release and that `.env` filled in; Compose without it refuses to start. **All commands for the
server are run in `/data/apps/topgym`**:

```sh
cd /data/apps/topgym
```

Needs Docker Engine 25 and Compose 2.20.2 or newer (for `start_interval`), and Tailscale with HTTPS
certificates turned on. `docker version` and `docker compose version` say what is there.

## With TriCore

On a server with TriCore, it takes the place of the script and of the folder `/data/apps/topgym`. TriCore
builds `compose.yaml` in the root of the repository, as the Compose project `tricore-topgym`.

1. Make the folder for the backups: `mkdir -p /data/apps/topgym-backups && chmod 700 /data/apps/topgym-backups`
2. Projects, New project, this repository, without deploying it yet.
3. Under Variables, fill in `WEB_ORIGIN` and `POSTGRES_PASSWORD` (secret), as `.env.example` explains.
4. Deploy. Then make your account and the HTTPS address as under Install.

Leave automatic updates off, and make a backup before each update. `http://topgym.lab` only leads to the
address in `WEB_ORIGIN`. For the commands below, use the containers directly:

```sh
docker exec tricore-topgym-backup-1 backup.sh now
docker exec -it tricore-topgym-api-1 node dist/bin/create-admin.js <username>
docker exec -it tricore-topgym-api-1 node dist/bin/reset-password.js <username>
```
```sh
docker stop tricore-topgym-api-1
docker exec tricore-topgym-backup-1 restore.sh topgym-<date>-<time>.dump --replace-all-data
```
After a restore, choose Start in TriCore. To go back to an older version, choose Roll back there; if the
update changed the database (see the two `diff` commands under Go back), first restore the backup made
before it, as here, and choose Roll back instead of Start.
Deleting the project in TriCore keeps the volume `tricore-topgym_db` with the database, and the backups.

**The rest of this page is for a server without TriCore.**

## Send a version to the server

On the development machine, in the repository, with your own name for `<server>`:

```sh
commit=$(git rev-parse --short=12 HEAD)
to=/data/apps/topgym/releases/$commit
git archive "$commit" | ssh <server> "mkdir -p $to.part && tar -x -C $to.part && mv -T $to.part $to"
echo "$commit"
```
Copies what is committed, and nothing else, and shows the name of the release: the `<commit>` below.
If it breaks off, run it again.

## Install

```sh
mkdir -p /data/apps/topgym/releases /data/apps/topgym-backups && chmod 700 /data/apps/topgym-backups
```
Makes the folders. They have to be yours, not root's; the backups are for your eyes only.

Send the version, as above. Then, in `/data/apps/topgym`:

```sh
releases/<commit>/deploy/home/topgym use <commit>
```
Makes it the current one.

```sh
test -e .env || cp current/deploy/home/.env.example .env; chmod 600 .env
```
Starts your settings. Fill in every value; the file explains each. The address in `WEB_ORIGIN` is that
of the server in the tailnet with port 8446, such as `https://machine.example.ts.net:8446`.

```sh
current/deploy/home/topgym up -d --build --wait
```
Builds and starts everything, and returns once all four are healthy.

```sh
current/deploy/home/topgym exec api node dist/bin/create-admin.js <username>
```
Makes your account and shows its temporary password once. The app asks for your own at the first
sign-in, and you add the others in Settings, People.

```sh
tailscale serve status
```
Shows what is served already. Port 8446 must not be among it.

```sh
sudo tailscale serve --bg --https=8446 http://127.0.0.1:8096
```
Puts HTTPS in front, on a port of its own; what is served on other ports stays.

```sh
tailscale serve status
```
Shows all that was there before, and the address to open on the phone. It has to be the one in
`WEB_ORIGIN`.

## Update

Send the new version, as above. Then:

```sh
current/deploy/home/topgym exec backup backup.sh now
```
Makes a backup first, and shows its name: you need it if you have to go back. Do not go on without.

```sh
current/deploy/home/topgym use <commit>
```
Makes the new version the current one, and shows which one was before.

```sh
current/deploy/home/topgym up -d --build --wait
```
Builds it and replaces what changed. The app is away for a few seconds; everyone stays signed in.

If this fails, `current/deploy/home/topgym logs --tail=50 api` says why. The database, the backups and
the old release are still there: go back.

## Go back

`<old>` is the release before, `<new>` the one to leave. An old version can run on the database of a
new one only if the new one did not change it:

```sh
diff -rq releases/<old>/apps/api/drizzle releases/<new>/apps/api/drizzle
diff -rq releases/<old>/apps/api/data releases/<new>/apps/api/data
```

**If both show nothing**, only the version changes, and nothing that was logged is lost:

```sh
current/deploy/home/topgym use <old>
```
```sh
current/deploy/home/topgym up -d --wait
```

**If one shows a difference**, the backup from before the update has to come back, too. What was logged
since is lost with it.

```sh
current/deploy/home/topgym exec backup backup.sh now
```
Keeps what is there now, in case you want to look at it later.

```sh
current/deploy/home/topgym stop api
```
```sh
current/deploy/home/topgym exec backup restore.sh topgym-<date>-<time>.dump --replace-all-data
```
With the name of the backup made before the update. The option is needed, because the database has
data. This works, too, when the API of the new version does not start.

```sh
current/deploy/home/topgym use <old>
```
```sh
current/deploy/home/topgym up -d --wait
```
Starts the old version, which was built already. Do not start the API before `use`: the new version
would change the database again.

## Clear up after updates

Keep the last two releases: the current one and the one to go back to.

```sh
readlink current; ls -lt releases
```
```sh
docker image ls --filter reference=topgym-api --filter reference=topgym-web --filter reference=topgym-backup
```
Show which one is current, and all there are, with the newest first.

For each one that is older than those two, and never the one that `readlink current` shows, whatever its
age:

```sh
rm -r releases/<commit>
```
```sh
docker image rm topgym-api:<commit> topgym-web:<commit> topgym-backup:<commit>
```
Removes that release and its images, and nothing of any other app. Do not use `docker image prune` or
`docker system prune` for this: they go for the images of all apps on the server.

## Backups

One is made every night at 03:00 on the server's clock, and at once if the server was off then. Each
is a file `topgym-<date>-<time>.dump` that only you can read. After a new one was made, those older
than 14 days are deleted, but the newest 14 always stay, however old they are. They are on the same
disk as the database: they protect against mistakes and bad updates, not against losing the disk.

```sh
current/deploy/home/topgym ps
```
Shows `backup` as unhealthy when the last backup failed or none was made for 26 hours.

```sh
current/deploy/home/topgym logs backup
```
Says why, and lists what was made and deleted.

```sh
current/deploy/home/topgym exec backup backup.sh now
```
Makes one now.

## Restore

```sh
current/deploy/home/topgym stop api
```
Stops the API, so that nothing is written meanwhile. The app says that there is no connection.

```sh
current/deploy/home/topgym exec backup restore.sh topgym-20261223-030000.dump
```
Restores that file from the backup folder into an empty database, such as that of a new installation.
If there is data, it refuses and changes nothing.

```sh
current/deploy/home/topgym exec backup restore.sh topgym-20261223-030000.dump --replace-all-data
```
Restores it over existing data, which is lost. If it fails half-way, the data is still as it was.

```sh
current/deploy/home/topgym up -d --wait
```
Starts the API again, which brings an older backup up to date. Everyone who was signed in at the time
of the backup is again.

## New password for an admin

Admins reset the passwords of others in the app. For an admin who lost their own:

```sh
current/deploy/home/topgym exec api node dist/bin/reset-password.js <username>
```
Shows a new temporary password once and signs them out everywhere.

```sh
current/deploy/home/topgym restart api
```
Only if the app still says "Too many tries": this forgets the failed ones.

## Remove

```sh
sudo tailscale serve --https=8446 off
```
Takes the address away; what is served on other ports stays.

```sh
current/deploy/home/topgym down --volumes
```
Deletes the containers and **the database with all training**. Without `--volumes` the database stays.

Remove the images of each release as under "Clear up after updates". Then:

```sh
rm -r /data/apps/topgym
```
Deletes the releases and your settings.

```sh
rm -r /data/apps/topgym-backups
```
Deletes the backups, too.

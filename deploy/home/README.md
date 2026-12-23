# TopGYM on a server of your own

Four containers in the Compose project `topgym`: `db` (PostgreSQL), `api`, `web` (Caddy, which serves
the app and passes `/api` on) and `backup`. Only `web` can be reached, from the server itself, at
`127.0.0.1:8096`. Tailscale Serve makes that an HTTPS address for the tailnet; phones keep the screen
awake during a workout only over HTTPS.

Needs Docker with Compose, and Tailscale with HTTPS certificates turned on. All commands are run in
this folder.

## Install

```sh
mkdir -p /data/apps/topgym-backups && chmod 700 /data/apps/topgym-backups
```
Makes the folder for the backups, for your eyes only; it has to be yours, not root's.

```sh
cp .env.example .env && chmod 600 .env
```
Starts your settings. Fill in every value; the file explains each. The address in `WEB_ORIGIN` is that
of the server in the tailnet with port 8446, such as `https://machine.example.ts.net:8446`.

```sh
docker compose up -d --build --wait
```
Builds and starts everything, and returns once all four are healthy.

```sh
docker compose exec api node dist/bin/create-admin.js <username>
```
Makes your account and shows its temporary password once. The app asks for your own at the first
sign-in, and you add the others in Settings, People.

```sh
sudo tailscale serve --bg --https=8446 http://127.0.0.1:8096
```
Puts HTTPS in front, on a port of its own; what is served on other ports stays.

```sh
tailscale serve status
```
Shows the address to open on the phone. It has to be the one in `WEB_ORIGIN`.

## Update

```sh
docker compose exec backup backup.sh now
```
Makes a backup first: a new version may change the database, and the old one cannot read it then.

```sh
git pull
```
Gets the new version.

```sh
docker compose up -d --build --wait
```
Builds it and replaces what changed. The app is away for a few seconds; everyone stays signed in.

To go back, check out the commit from before, stop the API, restore that backup and run the last
command again.

## Backups

One is made every night at 03:00 on the server's clock, and at once if the server was off then. Each
is a file `topgym-<date>-<time>.dump` that only you can read. They are deleted after 14 days, but only
after a new one was made. They are on the same disk as the database: they protect against mistakes
and bad updates, not against losing the disk.

```sh
docker compose ps
```
Shows `backup` as unhealthy when the last backup failed or none was made for 26 hours.

```sh
docker compose logs backup
```
Says why, and lists what was made and deleted.

```sh
docker compose exec backup backup.sh now
```
Makes one now.

## Restore

```sh
docker compose stop api
```
Stops the API, so that nothing is written meanwhile. The app says that there is no connection.

```sh
docker compose exec backup restore.sh topgym-20261223-030000.dump
```
Restores that file from the backup folder into an empty database, such as that of a new installation.
If there is data, it refuses and changes nothing.

```sh
docker compose exec backup restore.sh topgym-20261223-030000.dump --replace-all-data
```
Restores it over existing data, which is lost. If it fails half-way, the data is still as it was.

```sh
docker compose start api
```
Starts the API again, which brings an older backup up to date. Everyone who was signed in at the time
of the backup is again.

## New password for an admin

Admins reset the passwords of others in the app. For an admin who lost their own:

```sh
docker compose exec api node dist/bin/reset-password.js <username>
```
Shows a new temporary password once and signs them out everywhere.

```sh
docker compose restart api
```
Only if the app still says "Too many tries": this forgets the failed ones.

## Remove

```sh
sudo tailscale serve --https=8446 off
```
Takes the address away; what is served on other ports stays.

```sh
docker compose down --volumes --rmi local
```
Deletes the containers, the images built here and **the database with all training**. Without
`--volumes` the database stays.

```sh
rm -r /data/apps/topgym-backups
```
Deletes the backups, too.

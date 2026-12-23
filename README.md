# TopGYM

A workout web app for a small group of friends.

- Design: `docs/superpowers/specs/2026-12-23-topgym-design.md`
- Terms: `GLOSSARY.md`

## Development

Needs Node 26, pnpm 12 and Docker.

```sh
pnpm install
pnpm db:up       # Postgres on 127.0.0.1:5433; the API tests need it too
pnpm test
pnpm typecheck
```

To run the app, copy `.env.example` to `.env` and run `pnpm dev`: the web app is at
http://localhost:5174 and passes `/api` on to the API, which applies the migrations and loads the
exercise list when it starts. `pnpm --filter api create-admin <username>` makes the first account.
`pnpm db:down` stops the database and keeps its data.

An admin who lost their password gets a temporary one with
`pnpm --filter api reset-password <username>`.

After changing `apps/api/src/db/schema.ts`, run `pnpm --filter api db:generate` and commit the
new files in `apps/api/drizzle/`.

The icon is `apps/web/public/icons/icon.svg`; after changing it, render the PNG files beside it
again at 180, 192 and 512 pixels.

## Browser tests

```sh
pnpm --filter @topgym/e2e exec playwright install chromium   # once
pnpm e2e
```

They build the app and start it with an API and a database of their own, `topgym_e2e`, on the server
of `pnpm db:up`. The security policy is the one of the real server. To test an app that runs already,
set `E2E_BASE_URL`, and `E2E_ADMIN` and `E2E_ADMIN_PASSWORD` to an admin who has chosen their
password; `E2E_IGNORE_HTTPS_ERRORS=true` accepts a certificate made for a rehearsal. They leave two
accounts behind each time, so do not point them at the app that people use.

## Deployment

`deploy/home/README.md` says how to install, update, back up and restore TopGYM on a server.

## Exercise data

Exercise data by MoveKit (https://movekit.com), CC BY 4.0. `apps/api/data/movekit.json` is its
dataset without the links to its media, written by `pnpm --filter api build-data`. How each
exercise is measured is ours, kept by hand in `apps/api/data/overlay.json`. An exercise is never
removed from these files once the app has used it, because past workouts refer to it; and one that
people use keeps its measure. The API does not start with files that break either rule.

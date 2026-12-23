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

To run the API, copy `.env.example` to `.env` and run `pnpm --filter api dev`. It applies the
migrations and loads the exercise list when it starts. `pnpm db:down` stops the database and keeps
its data.

After changing `apps/api/src/db/schema.ts`, run `pnpm --filter api db:generate` and commit the
new files in `apps/api/drizzle/`.

## Exercise data

Exercise data by MoveKit (https://movekit.com), CC BY 4.0. `apps/api/data/movekit.json` is its
dataset without the links to its media, written by `pnpm --filter api build-data`. How each
exercise is measured is ours, kept by hand in `apps/api/data/overlay.json`. An exercise is never
removed from these files once the app has used it, because past workouts refer to it.

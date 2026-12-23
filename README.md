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
migrations when it starts. `pnpm db:down` stops the database and keeps its data.

After changing `apps/api/src/db/schema.ts`, run `pnpm --filter api db:generate` and commit the
new files in `apps/api/drizzle/`.

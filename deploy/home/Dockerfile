# The three images of TopGYM, built from the root of the repository.
ARG NODE=node:26.15.1-alpine3.24
ARG CADDY=caddy:2.11.9-alpine
# As in compose.yaml. The tools for a backup have to be of the version of the database.
ARG POSTGRES=postgres:16.16-trixie

FROM ${NODE} AS build
RUN npm install --global pnpm@12.28.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @topgym/api... --filter @topgym/web...
COPY apps apps
COPY packages packages
RUN pnpm --filter @topgym/api build && pnpm --filter @topgym/web build
RUN pnpm --filter @topgym/api deploy --legacy --prod /api

FROM ${NODE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /api/node_modules node_modules
COPY --from=build /repo/apps/api/package.json ./
COPY --from=build /repo/apps/api/data data
COPY --from=build /repo/apps/api/drizzle drizzle
COPY --from=build /repo/apps/api/dist dist
USER node
EXPOSE 3001
CMD ["node", "dist/bin/server.js"]

FROM ${CADDY} AS web
COPY deploy/home/web.Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
USER nobody
EXPOSE 8080

FROM ${POSTGRES} AS backup
COPY --chmod=755 deploy/home/backup.sh deploy/home/restore.sh /usr/local/bin/
# That of PostgreSQL would be SIGINT, which a script that waits for `sleep` does not act on.
STOPSIGNAL SIGTERM
ENTRYPOINT []
CMD ["backup.sh"]

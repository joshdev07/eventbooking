# Build from the repo root:  docker build -f apps/api/Dockerfile -t event-pass-api .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/schema/package.json packages/schema/
COPY apps/api/package.json apps/api/
RUN npm ci --workspace @event-pass/api --workspace @event-pass/schema --include-workspace-root=false
COPY tsconfig.base.json ./
COPY packages/schema packages/schema
COPY apps/api apps/api
RUN npm run build -w @event-pass/schema && npm run build -w @event-pass/api \
 && npm prune --omit=dev --workspace @event-pass/api --workspace @event-pass/schema

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/node_modules node_modules
COPY --from=build /repo/packages/schema/package.json packages/schema/package.json
COPY --from=build /repo/packages/schema/dist packages/schema/dist
COPY --from=build /repo/apps/api/package.json apps/api/package.json
COPY --from=build /repo/apps/api/dist apps/api/dist
COPY --from=build /repo/apps/api/migrations apps/api/migrations
WORKDIR /repo/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrations run as a separate one-off step: docker compose run --rm api node dist/migrate.js
CMD ["node", "dist/server.js"]

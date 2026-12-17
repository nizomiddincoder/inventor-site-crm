# ─────────────────────────────────────────────────────────────────────────────
# CRM — one Dockerfile, three Railway services (build targets):
#   api → prisma migrate deploy + Express API        (railway.api.json)
#   web → Next.js standalone, proxies /api to API_URL (railway.web.json)
#   bot → Telegram bot, long polling                  (railway.bot.json)
# ─────────────────────────────────────────────────────────────────────────────
FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

# ── Dependencies ─────────────────────────────────────────────────────────────
FROM base AS deps
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/bot/package.json apps/bot/
RUN npm ci --no-audit --no-fund

# ── Build ────────────────────────────────────────────────────────────────────
FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build -w @edu-crm/shared \
 && npx --prefix apps/api prisma generate --schema apps/api/prisma/schema.prisma \
 && npm run build -w @edu-crm/api \
 && npm run build -w @edu-crm/web \
 && npm run build -w @edu-crm/bot

# ── API ──────────────────────────────────────────────────────────────────────
FROM base AS api
ENV NODE_ENV=production
# node_modules from the build stage: only there has `prisma generate` run.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/api ./apps/api
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/server.js"]

# ── Telegram bot ─────────────────────────────────────────────────────────────
FROM base AS bot
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/bot ./apps/bot
WORKDIR /app/apps/bot
CMD ["node", "dist/src/index.js"]

# ── Web ──────────────────────────────────────────────────────────────────────
FROM base AS web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Bind to all interfaces (the container hostname is not routable).
ENV HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
WORKDIR /app
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ── App: API + web in ONE service (railway.json) ───────────────────────────
# Last stage = the default when a Railway service has no config file / target.
# web listens on $PORT, API on 127.0.0.1:4000 (see scripts/start-all.sh).
FROM base AS app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Full node_modules (prisma client + next) — a superset of the web standalone one.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/apps/bot ./apps/bot
COPY --from=build /app/apps/web/.next/standalone/apps/web ./apps/web
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
COPY scripts/start-all.sh /usr/local/bin/start-all.sh
RUN chmod +x /usr/local/bin/start-all.sh
WORKDIR /app
EXPOSE 3000
CMD ["/usr/local/bin/start-all.sh"]

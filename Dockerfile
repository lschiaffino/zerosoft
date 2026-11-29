# Zerosoft — self-host image. SQLite in /app/data (mount a volume) or Turso via env.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# El build de Next pasa el heap por defecto de Node (el mismo tope que usa el check de CI).
ENV NODE_OPTIONS=--max-old-space-size=10240
# El build prerenderiza páginas estáticas; usa una base temporal.
# Heap de 10 GB para el build, el mismo que el build de CI (subió el 2026-11-24: con 6 GB el build de todas las
# apps se queda sin memoria).
RUN NODE_OPTIONS=--max-old-space-size=10240 NEXTAUTH_SECRET=build-only TURSO_DATABASE_URL=file:/tmp/build.db npm run build && npm prune --omit=dev && mkdir -p public

FROM node:24-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 UPLOADS_DIR=/app/uploads
RUN useradd --system --uid 1001 zerosoft && mkdir -p /app/data /app/uploads && chown -R zerosoft /app/data /app/uploads
COPY --from=build --chown=zerosoft /app/.next ./.next
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build /app/package.json /app/next.config.mjs ./
COPY --from=build /app/content ./content
COPY --from=build /app/messages ./messages
USER zerosoft
EXPOSE 3000
VOLUME ["/app/data", "/app/uploads"]
CMD ["npx", "next", "start", "-p", "3000"]

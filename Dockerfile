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
# Heap del build de Next, en MB. Con todas las apps pasa los 6 GB: el mismo tope que el job build de CI
# (tests/unit/docker-heap.test.ts los mantiene parejos). En una máquina con menos memoria:
# docker build --build-arg NODE_HEAP_MB=... (si no alcanza, el build se corta sin memoria).
ARG NODE_HEAP_MB=10240
# Vacío: `next build` corre typecheck y lint (self-host). El job docker del CI pasa 1, como el job build:
# el job check ya los corre, y repetirlos llevaba la imagen al tope de 30 min (next.config.mjs, buildChecksConfig).
ARG NEXT_SKIP_BUILD_CHECKS=
# El build prerenderiza páginas estáticas; usa una base temporal.
RUN NEXT_SKIP_BUILD_CHECKS=${NEXT_SKIP_BUILD_CHECKS} NODE_OPTIONS=--max-old-space-size=${NODE_HEAP_MB} NEXTAUTH_SECRET=build-only TURSO_DATABASE_URL=file:/tmp/build.db npm run build && npm prune --omit=dev && mkdir -p public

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

# syntax=docker/dockerfile:1.12
#
# BlizzardVerse container image: self-host / Kubernetes / Cloud Run alternative to Vercel.
#
#   docker build -t blizzardverse --build-arg MEDIA_PUBLIC_URL=https://media.example-cdn.com .
#   docker build --target migrate -t blizzardverse-migrate .     # one-off db:init / key rotation job
#
# Runtime stage: distroless Node 22 (no shell, no package manager), UID 65532, app files
# owned by root and read-only, compatible with readOnlyRootFilesystem (writable: /tmp and
# /app/.next/cache via emptyDir; see infra/k8s/deployment.yaml).
# Requires `output: "standalone"` in next.config.ts (requested from stream C).
#
# Base images: tags below; Renovate (`pinDigests`) rewrites them to `tag@sha256:…` in its
# first PR and keeps the digests current. supply-chain.yml warns while they are tag-only.
# No HEALTHCHECK (distroless has no shell/curl): use the K8s probes on /api/health.

# ---------------------------------------------------------------------------- deps
FROM node:25-trixie-slim AS deps
ENV PNPM_HOME=/pnpm CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store && pnpm install --frozen-lockfile

# ---------------------------------------------------------------------------- build
FROM node:25-trixie-slim AS build
ENV PNPM_HOME=/pnpm CI=true NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production
RUN corepack enable
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time values that next.config.ts bakes into the output (image remotePatterns).
ARG MEDIA_PUBLIC_URL=https://media.invalid
# Placeholder config so env validation passes during `next build`. Set only for this RUN
# (never ENV) so nothing persists in a layer; real secrets are injected at runtime.
RUN APP_ENV=test APP_URL=http://localhost:3000 GAME_ORIGIN=https://games.invalid \
    MEDIA_PUBLIC_URL="${MEDIA_PUBLIC_URL}" MONGODB_URI=mongodb://build.invalid:27017 \
    RATE_LIMIT_DRIVER=memory STORAGE_DRIVER=local EMAIL_PROVIDER=none \
    SESSION_SECRET=build-only-not-a-secret-000000000000 SCORE_SIGNING_SECRET=build-only-not-a-secret-111111111111 \
    ANON_ID_SALT=build-only-not-a-secret-222222222222 CRON_SECRET=build-only-not-a-secret-333333333333 \
    pnpm build \
 && test -f .next/standalone/server.js || { echo 'next.config.ts must set output: "standalone"'; exit 1; }

# ---------------------------------------------------------------------------- migrate (one-off jobs, has a shell; never serve traffic from it)
FROM build AS migrate
USER node
ENTRYPOINT ["pnpm"]
CMD ["db:init"]

# ---------------------------------------------------------------------------- runtime
# Debian 13: Google no longer updates the Debian 12 images, so their OpenSSL and glibc stay unpatched.
FROM gcr.io/distroless/nodejs22-debian13:nonroot AS runtime
ARG VCS_REF=unknown
LABEL org.opencontainers.image.title="blizzardverse" \
      org.opencontainers.image.description="BlizzardVerse browser game portal (Next.js standalone)" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.licenses="UNLICENSED"
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
# Copied as root:root (default) → the non-root runtime user cannot modify application code.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
# Games, key art and icons. `next start` serves them; the standalone output leaves them out.
COPY --from=build /app/public ./public
USER 65532:65532
EXPOSE 3000
# Entrypoint of the distroless image is /nodejs/bin/node.
CMD ["server.js"]

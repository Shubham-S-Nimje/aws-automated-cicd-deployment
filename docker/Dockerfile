# =============================================================================
# Deployment Manager - production Docker image (Next.js standalone output)
#
# Build from the repository root (the build context is the application folder):
#   docker build -f docker/Dockerfile -t deployment-manager:latest application
# =============================================================================

# ---------- Stage 1: install dependencies ----------
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------- Stage 2: build the application ----------
FROM node:24-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---------- Stage 3: small runtime image ----------
FROM node:24-alpine AS runner
WORKDIR /app

# The version label is passed in by Jenkins (e.g. build number) and is shown
# by /api/health, so you can always see which version a container is running.
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_VERSION=${APP_VERSION}

# Only the files needed to run: the standalone server and static assets.
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static

# Do not run as root inside the container.
USER node

EXPOSE 3000

# Database settings (DB_HOST, DB_USER, DB_PASSWORD, ...) are NOT baked into the
# image. They are supplied at runtime with --env-file or -e.
CMD ["node", "server.js"]

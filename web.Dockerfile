# Dockerfile for the Web Application - v2 (Simplified)

# ---- Base ----
# Sets up Node.js and pnpm.
FROM node:24 AS base
RUN npm install -g pnpm
WORKDIR /usr/src/app

# ---- Dependencies ----
# Install ALL dependencies in a single layer, including devDependencies.
# This layer is cached as long as package files don't change.
FROM base AS dependencies
COPY .npmrc pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY src/package.json ./src/
COPY web/package.json ./web/
RUN CI=true pnpm install --frozen-lockfile

# ---- Development ----
# Installs all dependencies and sets up for hot-reloading.
FROM dependencies AS development
USER root
RUN apt-get update && apt-get install -y --no-install-recommends gosu && \
    rm -rf /var/lib/apt/lists/*
# Copy entrypoint script and grant execution rights
COPY --chown=node:node ./docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Set the entrypoint to our script
ENTRYPOINT ["docker-entrypoint.sh"]

# Set the working directory for the web app
WORKDIR /usr/src/app/web

# The command to run the development server
CMD ["pnpm", "dev"]

# ---- Final Production Image ----
# Build the application and prune dev dependencies.
FROM dependencies AS production
# Copy all source code from the host machine first
COPY --chown=node:node . .

USER root
# Install any runtime OS packages here if needed (e.g., openssl for Prisma)
RUN apt-get update && apt-get install -y --no-install-recommends openssl && \
    rm -rf /var/lib/apt/lists/*
# Generate into the root-owned dependency tree before dropping privileges.
# COPY above already gives node ownership of the application/build directories.
# Avoid recursively chowning node_modules: overlay filesystem copy-up makes it slow.
RUN pnpm exec prisma generate

# Switch to the non-root user
USER node

# The node_modules are already here from the 'dependencies' stage.
# Now, we can build and generate code.

# Accept build arguments for client-side environment variables
ARG APP_VERSION
ARG APP_ENV
ARG NEXT_PUBLIC_APP_ENV
ARG RAILWAY_GIT_COMMIT_SHA
ARG RAILWAY_DEPLOYMENT_ID
ARG RAILWAY_ENVIRONMENT_NAME
ARG RAILWAY_GIT_BRANCH
ARG DEPLOYMENT_ID
ARG SOURCE_VERSION
ARG NEXT_SERVER_ACTIONS_ENCRYPTION_KEY
ARG AUTH_SECRET
ARG NEXTAUTH_SECRET
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ENV NEXT_PUBLIC_POSTHOG_KEY=$NEXT_PUBLIC_POSTHOG_KEY
ENV NEXT_PUBLIC_POSTHOG_HOST=$NEXT_PUBLIC_POSTHOG_HOST
ENV APP_VERSION=$APP_VERSION
ENV APP_ENV=$APP_ENV
ENV NEXT_PUBLIC_APP_ENV=$NEXT_PUBLIC_APP_ENV
ENV RAILWAY_GIT_COMMIT_SHA=$RAILWAY_GIT_COMMIT_SHA
ENV RAILWAY_DEPLOYMENT_ID=$RAILWAY_DEPLOYMENT_ID
ENV RAILWAY_ENVIRONMENT_NAME=$RAILWAY_ENVIRONMENT_NAME
ENV RAILWAY_GIT_BRANCH=$RAILWAY_GIT_BRANCH
ENV DEPLOYMENT_ID=$DEPLOYMENT_ID
ENV SOURCE_VERSION=$SOURCE_VERSION
ENV NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$NEXT_SERVER_ACTIONS_ENCRYPTION_KEY

# 2. Build the Next.js application
# Railway's builder supports cache mounts only. Source-map upload requires a
# separate CI build with a build-only credential; it stays disabled in this image.
# Full Webpack compilation needs more than 4GiB; scope this headroom to the build.
RUN POSTHOG_UPLOAD_SOURCEMAPS=false NODE_OPTIONS="--max-old-space-size=6144" pnpm --filter web run build

# 3. Prune dev dependencies to create a lean, production-only node_modules
# RUN CI=true pnpm prune --prod # This command is broken and removes 'next'

EXPOSE 3000
WORKDIR /usr/src/app/web
# Only the running website needs to warm its own caches before accepting traffic.
ENV WEBSITE_WARMUP=1
# Deliver Railway's SIGTERM directly to Next so it can finish in-flight requests.
CMD ["node", "node_modules/next/dist/bin/next", "start"]

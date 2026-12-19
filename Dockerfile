# syntax=docker/dockerfile:1
#
# google-mcp-host in a container: Bun builds, Node runs. The base images are
# pinned by digest; Dependabot's docker ecosystem bumps them.

# --- build ---------------------------------------------------------------------
# Runs on the build machine's platform: TypeScript 7, Biome, and knip ship
# per-platform native binaries as dev dependencies. The output is plain
# JavaScript, so it copies into the runtime image of any target platform.
FROM --platform=$BUILDPLATFORM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.base.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN bun run build
# The bins on PATH (google-mcp-doctor for `docker exec`), and an empty config
# directory; the runtime stage runs no shell to make either.
RUN mkdir -p /out/bin /data && bun -e ' \
  const { symlinkSync } = require("node:fs"); \
  for (const [name, target] of Object.entries(require("./package.json").bin)) \
    symlinkSync(`/app/${target.replace(/^\.\//, "")}`, `/out/bin/${name}`);'

# --- production dependencies ---------------------------------------------------
# Every runtime dependency is pure JavaScript, so the build platform's install
# serves every target platform.
FROM --platform=$BUILDPLATFORM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS prod-deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# --- runtime -------------------------------------------------------------------
FROM node:26-trixie-slim@sha256:733cc443cf6497f7bbaa3e522c0367f36a806b53713eae68cbc28bfbc5e8849b
# GOOGLE_MCP_DIR is the config volume. GOOGLE_MCP_FILES_DIR confines every
# local file path Gmail reads or writes to /files, which the image does not
# create: those paths are refused until a directory is mounted there.
ENV NODE_ENV=production \
    GOOGLE_MCP_DIR=/data \
    GOOGLE_MCP_FILES_DIR=/files
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
COPY LICENSE NOTICE.md ./
COPY --from=build /out/bin/ /usr/local/bin/
COPY --from=build --chown=1000:1000 --chmod=700 /data /data
USER 1000:1000
VOLUME /data
# 8765 serves MCP; 8766 is the setup page, open only with --setup.
EXPOSE 8765 8766
# Loopback-only and token-free: GET /healthz on 127.0.0.1:8765. A host moved
# to another --port needs a matching healthcheck.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "/app/dist/host/index.js", "--healthcheck"]
ENTRYPOINT ["node", "/app/dist/host/index.js"]
# Setup stays off unless --setup or GOOGLE_MCP_HOST_SETUP=1 turns it on.
CMD ["--host", "0.0.0.0"]

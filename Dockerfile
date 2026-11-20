# syntax=docker/dockerfile:1
# ----------------------------------------------------------------------
# SVideoDownload production image.
# Bundles the Next.js standalone server + yt-dlp + ffmpeg (for merging
# video/audio streams and audio transcoding).
# ----------------------------------------------------------------------

FROM node:22.23.4-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1

# ---- deps ----
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
COPY .npmrc ./
RUN npm ci

# ---- builder ----
FROM base AS builder
WORKDIR /app
# 🔴 The build needs more than Node's default heap (~2 GB): webpack ran out of memory at
# 1.9 GB and the Railway build failed (2026-10-15, reproduced from a clean checkout; the
# commit before that day's work failed the same way, so it is the app's size, not one
# change). 4 GB passes with ~4.9 GB peak memory across the build's processes. Build stage
# only: the running server keeps Node's default.
ENV NODE_OPTIONS=--max-old-space-size=4096
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- runner ----
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

# Runtime media tooling.
# Network steps retry (2026-10-23: a Railway image build failed in "Build image" while the same code built
# fine at the same 4 GB heap locally). A momentary apt mirror or GitHub hiccup should cost a retry, not a deploy.
# `-f` makes an HTTP error fail the build instead of saving an error page as the yt-dlp binary.
RUN apt-get -o Acquire::Retries=5 update \
  && apt-get -o Acquire::Retries=5 install -y --no-install-recommends ca-certificates ffmpeg python3 curl aria2 \
  && curl -fL --retry 5 --retry-delay 3 --retry-all-errors https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
  && chmod a+rx /usr/local/bin/yt-dlp \
  && rm -rf /var/lib/apt/lists/*

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# 2026-09-20 — the media preflight (server/preflight): the ONNX runtime, loaded
# by a computed name so no tracer bundles it, must be present here as a plain
# node_modules package; only the linux/x64 binding is kept (the darwin and
# win32 ones are ~120 MB of dead weight). The two small models ride with it.
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/onnxruntime-node ./node_modules/onnxruntime-node
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/onnxruntime-common ./node_modules/onnxruntime-common
RUN rm -rf ./node_modules/onnxruntime-node/bin/napi-v3/darwin ./node_modules/onnxruntime-node/bin/napi-v3/win32
COPY --from=builder --chown=nextjs:nodejs /app/server/preflight/models ./server/preflight/models

# 🔴 The entrypoint refreshes yt-dlp on every container START — see the long note
# in the script. Installing it at BUILD time only (the RUN above) freezes it at
# image-build date, and a few weeks of YouTube player changes is all it takes for
# every YouTube download to fail while metadata still works.
#
# `chown` on the binary matters: the entrypoint writes the refreshed copy back
# over this path while running as `nextjs`, and without ownership that write
# silently no-ops and the update quietly does nothing.
#
# 🔴 NO COMMENTS INSIDE THE `RUN` CONTINUATION. A `#` line between `\`-joined
# lines is not portable across Docker builders — some strip it, some pass it to
# the shell, and the one that passes it fails the build with a syntax error.
# That is what broke the Railway build (2026-08-11). Comments go above the
# instruction, never inside it.
COPY --chown=nextjs:nodejs docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && chown nextjs:nodejs /usr/local/bin/yt-dlp

USER nextjs
EXPOSE 3000
ENV PORT=3000 HOSTNAME=0.0.0.0 YTDLP_PATH=/usr/local/bin/yt-dlp ARIA2C_PATH=/usr/bin/aria2c

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://localhost:3000/api/health?live=1" || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.js"]

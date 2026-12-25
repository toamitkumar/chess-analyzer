# Three stages: build the frontend, install the backend packages, then copy both
# into a small image that holds only what is needed to run the app.

# 1. Frontend. Its output is the same for every processor type, so it is built
#    once on the machine's own type instead of under slow emulation.
FROM --platform=$BUILDPLATFORM node:20-trixie-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npx ng build --configuration production

# 2. Backend packages. sqlite3 contains compiled code for one processor type, so
#    this stage runs on the target type. The full (not slim) image has a compiler,
#    used if there is no ready-made sqlite3 to download.
FROM node:20-trixie AS backend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# 3. The image that runs.
FROM node:20-trixie-slim AS runtime
LABEL org.opencontainers.image.source="https://github.com/toamitkumar/chess-analyzer" \
      org.opencontainers.image.title="chess-analyzer" \
      org.opencontainers.image.licenses="MIT"

RUN apt-get update \
 && apt-get install -y --no-install-recommends stockfish \
 && rm -rf /var/lib/apt/lists/*

# Debian puts stockfish in /usr/games. AUTH_MODE is deliberately not set here:
# without it the app requires Supabase login.
ENV NODE_ENV=production \
    PORT=3000 \
    PATH=/usr/games:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

WORKDIR /app
COPY package.json ./
COPY --from=backend /build/node_modules ./node_modules
COPY src ./src
COPY --from=frontend /build/frontend/dist/chess-analyzer ./frontend/dist/chess-analyzer

# The app itself stays owned by root; the app's user can write only to data/.
RUN mkdir data && chown node:node data
USER node

EXPOSE 3000
# The server shuts down cleanly on SIGINT, not on Docker's default SIGTERM.
STOPSIGNAL SIGINT
# The server starts to listen once Stockfish is ready, which may take up to a minute.
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=90s --start-interval=2s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/auth/mode`).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "src/api/api-server.js"]

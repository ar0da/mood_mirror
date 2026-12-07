# API image for Railway (D3). Build context: the repo root (railway.json points here).
# The CoinGecko key is never in the image: Railway passes COINGECKO_API_KEY as a variable at run time.
FROM node:24-slim

WORKDIR /app

# Manifests first so the dependency layer is cached. npm ci checks every workspace listed in the lockfile.
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/extension/package.json apps/extension/
COPY apps/web/package.json apps/web/
COPY packages/engine/package.json packages/engine/
# Only the API, the engine and the root tools (tsx runs the TypeScript sources); not the extension's build tools.
RUN npm ci -w @mood-mirror/api -w @mood-mirror/engine --include-workspace-root --ignore-scripts && npm cache clean --force

COPY packages/engine packages/engine
COPY apps/api apps/api

# The SQLite file lives on the Railway volume mounted at /data. Railway sets PORT.
ENV DATA_DIR=/data
CMD ["npm", "run", "start", "-w", "apps/api"]

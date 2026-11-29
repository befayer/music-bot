# One file, two images: `web` (nginx: the app + secured media) and `api` (Node: API + ingest with ffmpeg).

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN VITE_SERVER_MODE=1 BASE_PATH=/ pnpm build && rm -rf dist/audio dist/catalog.json

FROM nginx:stable-alpine@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3 AS web
COPY --from=build /app/dist /usr/share/nginx/html
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS api
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY server ./server
COPY src/types.ts ./src/types.ts
COPY public/catalog.json ./public/catalog.json
ENV NODE_ENV=production MEDIA_DIR=/srv/media MASTERS_DIR=/srv/masters
RUN mkdir -p /srv/media /srv/masters /srv/import /srv/backups && chown -R node:node /srv
USER node
EXPOSE 3000
CMD ["node", "--import", "tsx", "server/main.ts"]

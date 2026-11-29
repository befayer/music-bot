# One file, two images: `web` (nginx: the app + secured media) and `api` (Node: API + ingest with ffmpeg).

FROM node:22.16-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN BASE_PATH=/ pnpm build

FROM nginx:1.27-alpine AS web
COPY --from=build /app/dist /usr/share/nginx/html
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template

FROM node:22.16-bookworm-slim AS api
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY server ./server
COPY src/types.ts ./src/types.ts
COPY public/catalog.json ./public/catalog.json
ENV NODE_ENV=production MEDIA_DIR=/srv/media MASTERS_DIR=/srv/masters
EXPOSE 3000
CMD ["node", "--import", "tsx", "server/main.ts"]

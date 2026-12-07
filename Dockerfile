FROM node:26-alpine AS build
RUN apk upgrade --no-cache && npm install -g bun@1.3.13
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
# L'app Lovable cible Cloudflare Workers par défaut ; le déploiement Node a besoin du preset node-server.
ENV NITRO_PRESET=node-server
RUN bun run build

FROM node:26-alpine
# The date keys the build cache so this layer installs today's OS fixes; AppJet keeps it current on deploy.
RUN echo "os-refresh 2026-12-07" && apk upgrade --no-cache
WORKDIR /app
COPY --from=build /app/.output ./.output
# Valeurs publiques Supabase (URL + clé publishable) utilisées par le middleware SSR via process.env.
COPY --from=build /app/.env ./.env
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV NITRO_PORT=3000
ENV NITRO_HOST=0.0.0.0
EXPOSE 3000
RUN mkdir -p /app /home/appjet && chown -R 10001:10001 /app /home/appjet
ENV HOME=/home/appjet
USER 10001:10001
CMD ["node", "--env-file-if-exists=.env", ".output/server/index.mjs"]

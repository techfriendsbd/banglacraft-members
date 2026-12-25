# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS browser
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-noto-core poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-ben && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1 CHROMIUM_PATH=/usr/bin/chromium

FROM browser AS development
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]

FROM development AS build
RUN mkdir -p public && npm run build

FROM browser AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/scripts/import-public.mjs ./scripts/import-public.mjs
COPY --from=build --chown=node:node /app/scripts/portal-data.mjs ./scripts/portal-data.mjs
COPY --from=build --chown=node:node /app/scripts/membership-websocket.mjs ./scripts/membership-websocket.mjs
COPY --from=build --chown=node:node /app/lib/membership-events.mjs ./lib/membership-events.mjs
COPY --from=build --chown=node:node /app/node_modules/ws ./node_modules/ws
COPY --from=build --chown=node:node /app/node_modules/csv-parse ./node_modules/csv-parse
COPY --from=build --chown=node:node /app/node_modules/playwright-core ./node_modules/playwright-core
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node
EXPOSE 3000
CMD ["node", "server.js"]

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 SERVE_CLIENT=true
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY scripts/import-marketplace.ts ./scripts/import-marketplace.ts
RUN mkdir -p /app/data && chown node:node /app/data
ARG APP_REVISION=unknown
ENV APP_REVISION=$APP_REVISION
USER node
EXPOSE 3000
CMD ["node", "src/server/main.ts"]

# Build stage: install dev tools and build the web app.
FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Runtime stage: the server has no npm runtime dependencies (node:http + node:sqlite).
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DB_PATH=/app/data/munshi.db TZ=Asia/Kolkata
COPY package.json ./
COPY server ./server
COPY src/engine ./src/engine
COPY src/shared ./src/shared
COPY --from=build /app/dist ./dist
RUN mkdir -p /app/data
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD node -e "fetch('http://localhost:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.ts"]

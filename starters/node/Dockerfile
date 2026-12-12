# The Launchpad contract: one container that serves HTTP on $PORT (8080).
# Node 24 runs TypeScript directly, so there's no build step.

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

USER node
EXPOSE 8080
CMD ["node", "src/server.ts"]

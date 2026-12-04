# Small, pinned base image
FROM node:22-alpine

ENV NODE_ENV=production

# CI passes the git commit SHA so /version shows exactly which commit is running
ARG APP_VERSION
ENV APP_VERSION=${APP_VERSION}
WORKDIR /app

# Install dependencies first: this layer is cached until package-lock.json changes
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

# Don't run as root inside the container
USER node

EXPOSE 3000

# Docker marks the container unhealthy if /health stops answering
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "src/server.js"]

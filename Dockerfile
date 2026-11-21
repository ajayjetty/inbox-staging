# Inbox in a container. There is no build step: the server runs its TypeScript directly.
# Not run by the build session (no Docker on that machine). See docs/self-hosting.md.
FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

# Dependencies first, so a change to the code does not download them again.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY clients ./clients
COPY tools ./tools
COPY examples ./examples
COPY tsconfig.json LICENSE ./

# Run as an ordinary user, not root. The data folder is only used when no DATABASE_URL is given.
RUN mkdir -p /data && chown -R node:node /data /app
USER node
ENV INBOX_HOST=0.0.0.0 PORT=4100 INBOX_DATA_DIR=/data
EXPOSE 4100
VOLUME ["/data"]

# The container is healthy when the server answers and can reach its database.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4100)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node_modules/.bin/tsx", "src/server/main.ts"]

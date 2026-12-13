# Self-hosted Tack (docs/self-hosting.md): docker build -t tack . && docker run -d -p 3000:3000 -v tack-data:/app/data --name tack tack
FROM node:26-slim
WORKDIR /app
# The build starts workerd (through the Cloudflare Vite plugin), which needs the system's CA certificates. pnpm is the
# version that wrote pnpm-lock.yaml: a newer one can refuse it.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@12.3.4
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# No scripts: `prepare` sets git hooks, and there's no git here.
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm exec cf build && mkdir -p data && chown node:node data
USER node
ENV HOST=0.0.0.0 PORT=3000 DATA_DIR=/app/data
EXPOSE 3000
VOLUME /app/data
CMD ["node", "server/node.ts"]

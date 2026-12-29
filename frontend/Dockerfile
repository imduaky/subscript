# syntax=docker/dockerfile:1
# Build from the repository root so workspace dependencies (`@subscript/core`) are available:
#   docker build -f frontend/Dockerfile -t subscript-frontend .

FROM node:24-slim AS builder

RUN npm install -g pnpm@12

WORKDIR /app

# Copy workspace manifests first to maximize Docker layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json ./packages/core/package.json
COPY frontend/package.json ./frontend/package.json

# Install dependencies for @subscript/frontend and its workspace dependency @subscript/core
RUN CI=true pnpm install --frozen-lockfile --filter @subscript/frontend...

# Copy shared core package and frontend source
COPY packages/core ./packages/core
COPY frontend ./frontend

RUN pnpm run build:frontend


FROM nginx:stable-alpine AS runtime

COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
    listen 80;
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types
        text/plain
        text/css
        text/javascript
        application/javascript
        application/json
        image/svg+xml;

    # Immutable caching for Vite fingerprinted assets
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # Always revalidate SPA entry point on deploy
    location = /index.html {
        add_header Cache-Control "no-cache";
    }

    # SPA history API fallback
    location / {
        try_files $uri $uri/ /index.html;
    }
}
EOF

COPY --from=builder /app/frontend/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "--spider", "http://127.0.0.1:80/"]

CMD ["nginx", "-g", "daemon off;"]

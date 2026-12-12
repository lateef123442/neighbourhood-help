FROM node:22-bookworm-slim
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends clamav clamav-freshclam ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY worker.mjs ./worker.mjs
COPY entrypoint.sh ./entrypoint.sh
RUN chmod 0755 /app/entrypoint.sh && useradd --system --uid 10001 --create-home scanner && mkdir -p /var/lib/clamav /tmp && chown -R scanner:scanner /app /var/lib/clamav /tmp
USER scanner
ENTRYPOINT ["/app/entrypoint.sh"]

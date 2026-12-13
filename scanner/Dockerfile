FROM node:22-bookworm-slim
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends clamav clamav-freshclam ca-certificates && rm -rf /var/lib/apt/lists/* \
 && sed -i '/^NotifyClamd /d' /etc/clamav/freshclam.conf
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY worker.mjs ./worker.mjs
COPY entrypoint.sh ./entrypoint.sh
RUN chmod 0755 /app/entrypoint.sh \
 && useradd --system --uid 10001 --create-home scanner \
 && mkdir -p /var/lib/clamav /var/log/clamav /tmp \
 && touch /var/log/clamav/freshclam.log \
 && chmod 0600 /var/log/clamav/freshclam.log \
 && chown -R scanner:scanner /app /var/lib/clamav /var/log/clamav /tmp
USER scanner
ENTRYPOINT ["/app/entrypoint.sh"]

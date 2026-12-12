#!/bin/sh
set -eu
# Download/update only the public ClamAV signature database; evidence contents stay in this container.
freshclam --quiet || echo "Initial signature update unavailable; worker remains quarantined until a scan succeeds."
exec node /app/worker.mjs

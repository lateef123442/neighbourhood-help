#!/bin/sh
set -eu
# Fail closed: never scan identity documents if current signatures are unavailable.
# --stdout keeps freshclam logging on the container output stream for the non-root user.
freshclam --quiet --stdout
exec node /app/worker.mjs

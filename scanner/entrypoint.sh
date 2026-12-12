#!/bin/sh
set -eu
# Fail closed: never scan identity documents if a current signature database is unavailable.
freshclam --quiet
exec node /app/worker.mjs

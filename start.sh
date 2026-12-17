#!/usr/bin/env bash
# Start MedResults (builds the client if needed, then runs the server)
set -e
cd "$(dirname "$0")"

if [ ! -d client/dist ]; then
  echo "Building client…"
  (cd client && npm install --no-audit --no-fund && npm run build)
fi

cd server
exec node index.js

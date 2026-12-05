#!/bin/bash
# Deploy to CapRover app "botbuffet". Bundles only what the image needs; .env.local (the deploy token) never ships.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env.local; set +a
TAR=$(mktemp --suffix=.tar)
tar -cf "$TAR" Dockerfile captain-definition package.json package-lock.json .env src public scripts
curl -sS -X POST "${CAPROVER_URL:?set CAPROVER_URL in .env.local}/api/v2/user/apps/appData/botbuffet?detached=1" \
  -H "x-captain-app-token: $CAPROVER_APP_TOKEN" -H "x-namespace: captain" \
  -F "sourceFile=@$TAR"
echo
rm -f "$TAR"

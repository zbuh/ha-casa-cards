#!/bin/sh
# Compila e publica no HA: dist/casa-cards.js → /config/www/casa-cards/ e sobe o ?v= do recurso Lovelace.
set -e
cd "$(dirname "$0")"
CONFIG="${CONFIG_DIR:-$(cd ../.. && pwd)}"   # /config no add-on, /Volumes/config no Mac
npm run -s build
mkdir -p "$CONFIG/www/casa-cards"
cp dist/casa-cards.js "$CONFIG/www/casa-cards/casa-cards.js"
V=$(date +%Y%m%d%H%M%S)
URL="/local/casa-cards/casa-cards.js?v=$V"
ID=$(node scripts/ha.mjs lovelace/resources '{}' | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s).find(x=>x.url.startsWith('/local/casa-cards/'));console.log(r?r.id:'')})")
if [ -n "$ID" ]; then
  node scripts/ha.mjs lovelace/resources/update "{\"resource_id\":\"$ID\",\"res_type\":\"module\",\"url\":\"$URL\"}" >/dev/null
else
  node scripts/ha.mjs lovelace/resources/create "{\"res_type\":\"module\",\"url\":\"$URL\"}" >/dev/null
fi
echo "publicado: $URL ($(wc -c < dist/casa-cards.js) bytes)"

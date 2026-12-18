#!/bin/sh
# Vercel build for the web app (vercel.json buildCommand; Vercel limits that field to 256 characters).
# The web app calls the API on its own origin; Vercel proxies /v1/* to the Render API.
set -eu
WEB_URL="${WEB_URL:-https://event-pass-staging.vercel.app}"

npm run build
EXPO_PUBLIC_API_URL="$WEB_URL" npm run export:web
node infra/check-csp.mjs apps/app/dist

# With cleanUrls on, Vercel cannot rewrite to the export's [param].html pages:
# copy them to bracket-free names, which the rewrites in vercel.json point to.
cd apps/app/dist
cp 'i/[token].html' i/_token.html
cp 't/[token].html' t/_token.html
cp 'admin/[eventId].html' admin/_event.html
# Vercel shows its own error page for unknown addresses unless there is a 404.html.
cp '+not-found.html' 404.html

# Android checks /.well-known/assetlinks.json once, at app install, with a short timeout. The Render
# free plan sleeps when idle and needs up to a minute to wake, so verification can fail and links then
# open in the browser. Save the file as a static page (Vercel serves files before rewrites); if the
# API cannot be reached during the build, the rewrite to Render in vercel.json still serves it.
API_URL="${API_URL:-https://event-pass-staging-api.onrender.com}"
mkdir -p .well-known
if curl -sSf --retry 5 --retry-delay 10 --retry-all-errors -m 90 "$API_URL/.well-known/assetlinks.json" -o .well-known/assetlinks.json.tmp \
  && node -e "const a=JSON.parse(require('fs').readFileSync('.well-known/assetlinks.json.tmp','utf8'));if(!Array.isArray(a)||!a.length)process.exit(1)"; then
  mv .well-known/assetlinks.json.tmp .well-known/assetlinks.json
  echo "assetlinks.json saved as a static file"
else
  rm -f .well-known/assetlinks.json.tmp
  echo "WARNING: could not fetch assetlinks.json from the API; Vercel will proxy it to Render instead"
fi

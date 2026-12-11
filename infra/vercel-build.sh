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

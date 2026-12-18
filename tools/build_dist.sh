#!/bin/sh
# Cloudflare Pages 배포용 정적 산출물을 dist/에 모읍니다.
set -e
cd "$(dirname "$0")/.."
rm -rf dist
mkdir -p dist/data dist/icons
cp index.html app.css app.js calc.js manifest.json sw.js _headers dist/
cp data/app-data.js dist/data/
cp icons/* dist/icons/
echo "staged in dist/:"
find dist -type f | sort

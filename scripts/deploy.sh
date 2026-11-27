#!/bin/sh
# Builds the app and publishes dist/ to the gh-pages branch (GitHub Pages → https://befayer.github.io/music-bot/).
set -e
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin)
BASE_PATH=/music-bot/ pnpm build
cd dist
touch .nojekyll
git init -q -b gh-pages
git add -A
git -c user.name="$(git -C .. config user.name)" -c user.email="$(git -C .. config user.email)" commit -q -m "Deploy $(git -C .. rev-parse --short HEAD)"
git push -q -f "$REMOTE" gh-pages
rm -rf .git
echo "✓ deployed → https://befayer.github.io/music-bot/"

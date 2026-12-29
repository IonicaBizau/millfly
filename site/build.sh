#!/bin/sh
# Puts the website and the app together in dist/site: the page at the top, the app in app/.
set -e
cd "$(dirname "$0")/.."
rm -rf dist/site
mkdir -p dist/site
cp -R site/. dist/site/
rm dist/site/build.sh
cp -R web dist/site/app
touch dist/site/.nojekyll

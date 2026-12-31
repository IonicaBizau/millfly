#!/bin/sh
# Builds dist/Millfly.app (Intel + Apple silicon, macOS 11 or newer) and a zip. Needs only the Xcode command line tools.
set -e
cd "$(dirname "$0")/.."
VERSION=$(sed -n 's/.*"version":"\([^"]*\)".*/\1/p' package.json)
APP=dist/Millfly.app
rm -rf "$APP" dist/Millfly-Mac.zip
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
clang -fobjc-arc -Os -Wall -arch x86_64 -arch arm64 -mmacosx-version-min=11.0 mac/main.m \
  -framework Cocoa -framework WebKit -framework IOKit -framework UniformTypeIdentifiers -framework UserNotifications -framework JavaScriptCore -o "$APP/Contents/MacOS/Millfly"
cp -R web "$APP/Contents/Resources/web"
rm -f "$APP/Contents/Resources/web/sw.js" "$APP/Contents/Resources/web/.nojekyll"
cp mac/icon.icns "$APP/Contents/Resources/icon.icns"
sed "s/@VERSION@/$VERSION/g" mac/Info.plist > "$APP/Contents/Info.plist"
codesign --force --sign - "$APP"
ditto -c -k --keepParent "$APP" dist/Millfly-Mac.zip
echo "Built $APP ($(du -sh "$APP" | cut -f1 | tr -d ' ')) for $(lipo -archs "$APP/Contents/MacOS/Millfly")"

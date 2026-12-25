#!/bin/bash
# Makes out/Orbit.dmg on a Mac, for Apple chips and for Intel. Needs Apple's command line tools: xcode-select --install
# Node comes from nodejs.org and goes into the app, so nobody else needs it.
set -euo pipefail
cd "$(dirname "$0")"
NODE=v26.15.1
OLDEST=13.5
VERSION=$(sed -n 's/.*AssemblyVersion("\([0-9]*\.[0-9]*\.[0-9]*\).*/\1/p' app/Program.cs)
APP=out/mac/Orbit.app
PARTS=$APP/Contents/Resources/app
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

rm -rf out/mac out/Orbit.dmg
mkdir -p "$APP/Contents/MacOS" "$PARTS/page"

# the window
for chip in arm64 x86_64; do
  swiftc -O -swift-version 5 -target "$chip-apple-macos$OLDEST" app/mac/main.swift -o "$WORK/orbit-$chip" 2>&1 | tee "$WORK/said"
  # A function with a slightly wrong name would be left out without an error.
  if grep -q "nearly matches" "$WORK/said"; then exit 1; fi
done
lipo -create "$WORK/orbit-arm64" "$WORK/orbit-x86_64" -output "$APP/Contents/MacOS/Orbit"

# Node, checked against the list of nodejs.org
fetch() { curl -fsSL --retry 6 --retry-delay 5 --retry-all-errors "https://nodejs.org/dist/$NODE/$1" -o "$2"; }
fetch SHASUMS256.txt "$WORK/sums"
for chip in arm64 x64; do
  file=node-$NODE-darwin-$chip.tar.gz
  fetch "$file" "$WORK/$file"
  (cd "$WORK" && grep " $file\$" sums | shasum -a 256 -c -)
  tar -xzf "$WORK/$file" -C "$WORK"
done
lipo -create "$WORK/node-$NODE-darwin-arm64/bin/node" "$WORK/node-$NODE-darwin-x64/bin/node" -output "$PARTS/node"
cp "$WORK/node-$NODE-darwin-arm64/LICENSE" "$PARTS/node-license.txt"

cp ./*.mjs setup-claude.command "$PARTS/"
cp page/* "$PARTS/page/"

# the icon
mkdir "$WORK/Orbit.iconset"
for size in 16 32 128 256 512; do
  sips -z $size $size app/mac/icon.png --out "$WORK/Orbit.iconset/icon_${size}x$size.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) app/mac/icon.png --out "$WORK/Orbit.iconset/icon_${size}x$size@2x.png" >/dev/null
done
iconutil -c icns "$WORK/Orbit.iconset" -o "$APP/Contents/Resources/Orbit.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>io.github.lwykq.orbit</string>
  <key>CFBundleName</key><string>Orbit</string>
  <key>CFBundleExecutable</key><string>Orbit</string>
  <key>CFBundleIconFile</key><string>Orbit</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>$OLDEST</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>lwykq</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
plutil -lint "$APP/Contents/Info.plist"

# Signed without a name: Apple only gives one to paid accounts. Node keeps the signature of its makers.
codesign --verify --strict "$PARTS/node"
codesign --force --sign - "$APP"
codesign --verify --deep --strict "$APP"

ln -s /Applications out/mac/Applications
for try in 1 2 3 4; do
  hdiutil create -volname Orbit -srcfolder out/mac -fs HFS+ -format ULFO -ov out/Orbit.dmg && break
  [ $try = 4 ] && exit 1
  sleep 5
done
ls -lh out/Orbit.dmg

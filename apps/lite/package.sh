#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' Info.plist)
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
if [[ ${1:-} == release && "${GITHUB_REF_NAME:-}" != "lite-v$version" ]]; then
  echo 'Lite tag does not match Info.plist' >&2
  exit 1
fi
out=$(mktemp -d "${TMPDIR:-/tmp}/notarelite.XXXXXXXX")
trap 'rm -rf "$out"' EXIT
app="$out/image/Notare Lite.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$out/Lite.iconset"
cp Info.plist "$app/Contents/Info.plist"
cp Resources/*.txt ../../LICENSE "$app/Contents/Resources/"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" Icon.png --out "$out/Lite.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$((2*size))" "$((2*size))" Icon.png --out "$out/Lite.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$out/Lite.iconset" -o "$app/Contents/Resources/Lite.icns"
if [[ ${1:-} != release ]]; then
  swift build -c release --product NotareLite
fi
cp .build/release/NotareLite "$app/Contents/MacOS/"
test "$(lipo -archs "$app/Contents/MacOS/NotareLite")" = arm64
framework="$app/Contents/Frameworks/whisper.framework"
mkdir -p "$app/Contents/Frameworks"
ditto --arch arm64 .build/release/whisper.framework "$framework"
test "$(lipo -archs "$framework/whisper")" = arm64
# SwiftPM runs against its build-directory framework. The DMG must instead
# resolve its own nested, signed copy, including when moved to Applications.
install_name_tool -change '@rpath/whisper.framework/Versions/Current/whisper' \
  '@executable_path/../Frameworks/whisper.framework/Versions/Current/whisper' "$app/Contents/MacOS/NotareLite"
otool -L "$app/Contents/MacOS/NotareLite" | grep -F '@executable_path/../Frameworks/whisper.framework/' >/dev/null
sparkle="$app/Contents/Frameworks/Sparkle.framework"
ditto --arch arm64 .build/release/Sparkle.framework "$sparkle"
test "$(lipo -archs "$sparkle/Sparkle")" = arm64
otool -l "$app/Contents/MacOS/NotareLite" | grep -F 'path @executable_path/../Frameworks ' >/dev/null
# Lite is not sandboxed, so Sparkle never uses its XPC services.
rm -rf "$sparkle/XPCServices" "$sparkle/Versions/B/XPCServices"
sign_sparkle() {
  codesign "$@" "$sparkle/Versions/B/Autoupdate"
  codesign "$@" "$sparkle/Versions/B/Updater.app"
  codesign "$@" "$sparkle"
}
if [[ ${1:-} != release ]]; then
  codesign --force --sign - "$framework"
  sign_sparkle --force --sign -
  codesign --force --sign - --entitlements Entitlements.plist "$app"
  codesign --verify --deep --strict "$app"
  "$app/Contents/MacOS/NotareLite" &
  pid=$!
  sleep 4
  kill -0 "$pid"
  kill -TERM "$pid"
  wait "$pid" || :
  exit 0
fi
# Signing material is available only in the trusted tag job, never in PRs.
: "${APPLE_CERTIFICATE:?}" "${APPLE_CERTIFICATE_PASSWORD:?}" "${APPLE_API_KEY_P8_BASE64:?}" "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER_ID:?}"
keychain="$out/signing.keychain-db"
pass=$(openssl rand -hex 32)
# codesign resolves the identity through the user's search list even when
# security find-identity can see it directly in an isolated keychain.
security list-keychains -d user >"$out/search-list"
previous=()
while IFS= read -r entry; do
  previous+=("$entry")
done < <(sed -n 's/^[[:space:]]*"\(.*\)"[[:space:]]*$/\1/p' "$out/search-list")
test "${#previous[@]}" -gt 0
cleanup_signing() {
  security list-keychains -d user -s "${previous[@]}" || :
  security delete-keychain "$keychain" || :
  rm -rf "$out"
}
security create-keychain -p "$pass" "$keychain"
trap cleanup_signing EXIT
security list-keychains -d user -s "$keychain" "${previous[@]}"
security unlock-keychain -p "$pass" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
printf '%s' "$APPLE_CERTIFICATE" | base64 --decode >"$out/developer.p12"
security import "$out/developer.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$pass" "$keychain" >/dev/null
identity=$(security find-identity -v -p codesigning "$keychain" | awk '/Developer ID Application:/ {print $2; exit}')
test -n "$identity"
security find-identity -v -p codesigning | grep -F "$identity" >/dev/null
printf '%s' "$APPLE_API_KEY_P8_BASE64" | base64 --decode >"$out/key.p8"
notarize() {
  xcrun notarytool submit "$1" --key "$out/key.p8" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER_ID" --wait --output-format json >"$out/receipt.json"
  if ! jq -e '.status == "Accepted"' "$out/receipt.json" >/dev/null; then
    jq '{id, status, message}' "$out/receipt.json" >&2
    return 1
  fi
  echo "Apple accepted $(basename "$1")"
}
codesign --force --timestamp --options runtime --sign "$identity" "$framework"
sign_sparkle --force --timestamp --options runtime --sign "$identity"
codesign --force --timestamp --options runtime --sign "$identity" --entitlements Entitlements.plist "$app"
codesign --verify --deep --strict "$app"
ditto -c -k --keepParent "$app" "$out/Lite.zip"
notarize "$out/Lite.zip"
xcrun stapler staple "$app"
spctl -a -t exec "$app"
ln -s /Applications "$out/image/Applications"
dmg="Notare-Lite_${version}_aarch64.dmg"
hdiutil create -quiet -volname 'Notare Lite' -srcfolder "$out/image" -format UDZO "$dmg"
codesign --force --timestamp --sign "$identity" "$dmg"
notarize "$dmg"
xcrun stapler staple "$dmg"
xcrun stapler validate "$dmg"
shasum -a 256 "$dmg" >"$dmg.sha256"
# Installed copies compare CFBundleVersion, then accept only an app with the
# same Developer ID signature.
release="https://github.com/$GITHUB_REPOSITORY/releases"
cat >appcast.xml <<XML
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
<channel>
<title>Notare Lite</title>
<item>
<title>$version</title>
<pubDate>$(LC_ALL=C date -u '+%a, %d %b %Y %H:%M:%S +0000')</pubDate>
<sparkle:version>$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' Info.plist)</sparkle:version>
<sparkle:shortVersionString>$version</sparkle:shortVersionString>
<sparkle:minimumSystemVersion>$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' Info.plist)</sparkle:minimumSystemVersion>
<sparkle:fullReleaseNotesLink>$release/tag/lite-v$version</sparkle:fullReleaseNotesLink>
<enclosure url="$release/download/lite-v$version/$dmg" length="$(stat -f %z "$dmg")" type="application/octet-stream"/>
</item>
</channel>
</rss>
XML

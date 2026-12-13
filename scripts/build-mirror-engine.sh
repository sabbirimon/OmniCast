#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
upstream="$root/third_party/scrcpy"
# The revision is read from the index rather than from HEAD, because the index
# is what the next commit records. A commit that has not been made yet would
# otherwise build against the revision that is being replaced.
revision=$(git -C "$root" ls-files -s third_party/scrcpy | awk '{print $2}')
git -C "$upstream" cat-file -e "$revision:app/src/main.c"
# The release gate. Before anything is built, the newest upstream is checked,
# so that an upstream release which breaks the patch is found here and not on
# the machine that packages the app. The gate only stops the build when the
# patch genuinely does not fit; an upstream release that the patch still fits
# is fine, because the app needs nothing from upstream that it has not
# already been given.
if [[ "${OMNICAST_SKIP_RELEASE_GATE:-0}" != "1" ]]; then
  if ! node "$root/scripts/check-upstream.cjs"; then
    echo 'The release gate failed. The patch has to be rebased before a release is built.' >&2
    exit 1
  fi
fi
output="$root/.cache/mirror-source/$(uname -s)-$(uname -m)"
# Upstream FFmpeg does not support source directories whose paths contain spaces.
work=$(mktemp -d /tmp/omnicast-mirror.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
source="$work/source"
mkdir -p "$source"
git -C "$upstream" archive "$revision" | tar -xf - -C "$source"
# The OmniCast native sources are not a patch. They are files we wrote, and
# upstream has no opinion about them, so they are copied into the tree
# instead of being applied as a diff. A new upstream release therefore never
# conflicts with them, and only the edits to upstream's own files can.
if [[ -d "$root/native" ]]; then
  (cd "$root/native" && find . -type f -print0) | while IFS= read -r -d '' file; do
    mkdir -p "$source/$(dirname "$file")"
    cp "$root/native/$file" "$source/$file"
  done
fi
patch -s -d "$source" -p1 < "$root/scripts/omnicast-mirror.patch"
cd "$source"

case $(uname -s) in
  Darwin) host=macos; export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-13.0}" ;;
  Linux) host=linux ;;
  *) echo 'Use a Mac or Linux to build the native client.' >&2; exit 1 ;;
esac

if ! command -v wget >/dev/null; then
  wget() { curl --fail --silent --show-error --location --retry 3 "$1" --output "$3"; }
  export -f wget
fi

# The dependency sources and their builds are cached in the output directory,
# because they are the slow part of the build and they never change. The
# archives are copied in before the build, and the built installs are copied
# back out after it, so that the next build reuses them.
archives="$output/source/app/deps/work/sources"
installs="$output/source/app/deps/work/install"
mkdir -p "$archives" "$installs"
if [[ -d "$archives" ]]; then
  mkdir -p "$source/app/deps/work/sources"
  find "$archives" -maxdepth 1 -type f -exec cp {} "$source/app/deps/work/sources/" \;
fi
# A built dependency is reused as is. The deps scripts are idempotent, but
# they rebuild from scratch when their stamp is missing, and the FFmpeg build
# alone takes several minutes.
deps="$source/app/deps/work/install/$host-native-static"
if [[ -d "$installs/$host-native-static" ]]; then
  mkdir -p "$source/app/deps/work/install"
  cp -R "$installs/$host-native-static" "$source/app/deps/work/install/"
fi
# The cached install carries the prefix of the build it was made in, and that
# directory is gone by now. Every .pc file is rewritten to point at the
# install of this build, so that pkg-config finds the libraries. This happens
# before the deps scripts run, because they read these files themselves.
for pc in "$deps"/lib/pkgconfig/*.pc; do
  [[ -f "$pc" ]] || continue
  awk -v prefix="$deps" '/^prefix=/{print "prefix=" prefix; next} {print}' \
    "$pc" > "$pc.tmp" && mv "$pc.tmp" "$pc"
done
for dependency in sdl dav1d ffmpeg; do
  "app/deps/$dependency.sh" "$host" native static
done
if [[ -z "${OMNICAST_LIBUSB_PREFIX:-}" ]] && [[ -d /usr/local/opt/libusb/lib ]]; then
  # The Homebrew libusb is the same version as the one the deps script builds,
  # and it has the static archive that the static build needs. The deps script
  # cannot build it without automake, which is not always installed.
  OMNICAST_LIBUSB_PREFIX=/usr/local/opt/libusb
fi
if [[ -n "${OMNICAST_LIBUSB_PREFIX:-}" ]]; then
  libusb="$OMNICAST_LIBUSB_PREFIX"
  # The Homebrew archive is read only, and a copy keeps that mode. The cached
  # install is rewritten on every build, so the copy has to be writable.
  rm -f "$deps/lib/libusb-1.0.a"
  cp -R "$libusb/include/libusb-1.0" "$deps/include/"
  cp "$libusb/lib/libusb-1.0.a" "$deps/lib/"
  chmod u+w "$deps/lib/libusb-1.0.a"
  awk -v prefix="$deps" '/^prefix=/{print "prefix=" prefix; next} {print}' \
    "$libusb/lib/pkgconfig/libusb-1.0.pc" > "$deps/lib/pkgconfig/libusb-1.0.pc"
else
  app/deps/libusb.sh "$host" native static
fi
# The install is cached after libusb was staged, so that the cached copy has
# everything the build needs.
mkdir -p "$installs"
rm -rf "$installs/$host-native-static"
cp -R "$deps" "$installs/"
chmod -R u+w "$installs/$host-native-static"
unset PKG_CONFIG_PATH
export PKG_CONFIG_LIBDIR="$deps/lib/pkgconfig"
# The native tests are built and run with the --tests flag. They are not part
# of the normal build, because they are a check of the change, not of the
# binary that ships.
build_tests=false
if [[ "${1:-}" == '--tests' ]]; then
  build_tests=true
fi
meson setup "$work/build" \
  -Dc_args="-I$deps/include" -Dc_link_args="-L$deps/lib" \
  --buildtype=release --strip -Db_lto=true -Dcompile_server=false -Dportable=true -Dstatic=true \
  -Dtests="$build_tests"
ninja -C "$work/build" app/scrcpy
if [[ "$build_tests" == true ]]; then
  # The tests are the check of the native change, so a failure of one of them
  # fails the build.
  meson test -C "$work/build" --print-errorlogs
fi
# The dependency archives are cached for the next build.
find "$source/app/deps/work/sources" -maxdepth 1 -type f -exec cp {} "$archives/" \;
mkdir -p "$output"
cp "$work/build/app/scrcpy" "$output/omnicast-mirror"
# Stage the self-built client and its matching server for npm start and packaging.
platform=$(node -p "process.platform + '-' + process.arch")
tools="$root/.cache/engines/$platform/tools"
mkdir -p "$tools"
server_sha=7adb82c9634e015df3b34d7eef44a2a0fde4cd2a5d302a886e438e47f15c1739
verify_server() { node -e 'const fs=require("node:fs"), c=require("node:crypto"); process.exit(c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex")===process.argv[2]?0:1)' "$1" "$server_sha"; }
if [[ ! -f "$tools/scrcpy-server" ]] || ! verify_server "$tools/scrcpy-server"; then
  curl --fail --silent --show-error --location --retry 3 -o "$work/server" \
    https://github.com/Genymobile/scrcpy/releases/download/v5.1/scrcpy-server-v5.1
  verify_server "$work/server"
  cp "$work/server" "$tools/scrcpy-server"
fi
# The engine that this build replaces is kept beside the new one, so the app
# can fall back to it when the new one does not work.
#
# A new build of the engine can be worse than the one it replaced, and a
# mirror that does not open at all is worse than a mirror that opens with an
# older engine. So the engine that is working now is put aside before the
# new one takes its place, and it is put aside with the server that matches
# it, because a client and a server of different versions cannot talk to
# each other.
#
# The engine is looked for in both places it can be. On macOS the client
# lives inside a bundle of its own, at "OmniCast Mirror.app/Contents/MacOS",
# so after the first build there is no bare "omnicast-mirror" to look at,
# and the engine that is working now is inside the bundle.
current_engine="$tools/omnicast-mirror"
if [[ ! -f "$current_engine" && -f "$tools/OmniCast Mirror.app/Contents/MacOS/omnicast-mirror" ]]; then
  current_engine="$tools/OmniCast Mirror.app/Contents/MacOS/omnicast-mirror"
fi
if [[ -f "$current_engine" ]]; then
  # The version is read from the engine itself, so the fallback is named
  # after the engine it holds and not after the build that made it.
  version=$("$current_engine" --omnicast-capabilities 2>/dev/null \
    | sed -n 's/^version://p' | tr -d '[:space:]')
  [[ -n "$version" ]] || version=unknown
  # The old engines are cleared first, so only the one being replaced is
  # kept, and it is the closest thing to the engine that failed.
  rm -f "$tools"/omnicast-mirror-[0-9]* "$tools"/scrcpy-server-[0-9]*
  cp "$current_engine" "$tools/omnicast-mirror-$version"
  if [[ -f "$tools/scrcpy-server" ]]; then
    cp "$tools/scrcpy-server" "$tools/scrcpy-server-$version"
  fi
  chmod +x "$tools/omnicast-mirror-$version"
fi
cp "$output/omnicast-mirror" "$tools/omnicast-mirror"
# The window wears the mark of the app, and the client looks for it in the
# folder it lives in.
#
# The mark is OmniCast's own, not the one that comes with the upstream
# sources: the upstream one is the stock Android robot, and a mirror window
# wearing it looks like it belongs to some other program. The "disconnected"
# mark stays as it is, because it is upstream's own and says something about
# the phone rather than about us.
cp "$root/src/ui/omnicast.png" "$tools/scrcpy.png"
if [[ -f "$source/app/data/disconnected.png" ]]; then
  cp "$source/app/data/disconnected.png" "$tools/disconnected.png"
fi
# The client is put in a bundle of its own on macOS.
#
# A bare program has no bundle identifier, and the computer then treats every
# one of them as an application of its own. Each mirror window would get its
# own mark in the dock, and the user would see a row of the same icon instead
# of one icon that holds all of the windows. A bundle with an identifier
# makes the computer group them.
if [[ "$platform" == darwin-* ]]; then
  bundle="$tools/OmniCast Mirror.app"
  rm -rf "$bundle"
  mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
  mv "$tools/omnicast-mirror" "$bundle/Contents/MacOS/omnicast-mirror"
  cp "$root/assets/omnicast.icns" "$bundle/Contents/Resources/omnicast.icns"
  # The version of the bundle is the version of the app, read from the
  # package file, so that the mirror window can never say a version that is
  # a release behind the rest of the app.
  app_version=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$root/package.json','utf8')).version)")
  cat > "$bundle/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.omnicast.mirror</string>
  <key>CFBundleName</key><string>OmniCast Mirror</string>
  <key>CFBundleDisplayName</key><string>OmniCast Mirror</string>
  <key>CFBundleExecutable</key><string>omnicast-mirror</string>
  <key>CFBundleIconFile</key><string>omnicast.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$app_version</string>
  <key>CFBundleVersion</key><string>$app_version</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
  codesign --force --sign - "$bundle" >/dev/null 2>&1 || true
  printf '%s\n' "$bundle/Contents/MacOS/omnicast-mirror"
  exit 0
fi
printf '%s\n' "$tools/omnicast-mirror"

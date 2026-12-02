#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
upstream="$root/third_party/scrcpy"
revision=$(git -C "$root" ls-tree HEAD third_party/scrcpy | awk '{print $3}')
git -C "$upstream" cat-file -e "$revision:app/src/main.c"
output="$root/.cache/mirror-source/$(uname -s)-$(uname -m)"
# Upstream FFmpeg does not support source directories whose paths contain spaces.
work=$(mktemp -d /tmp/omnicast-mirror.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
source="$work/source"
mkdir -p "$source"
git -C "$upstream" archive "$revision" | tar -xf - -C "$source"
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

archives="$output/source/app/deps/work/sources"
if [[ -d "$archives" ]]; then
  mkdir -p "$source/app/deps/work/sources"
  find "$archives" -maxdepth 1 -type f -exec cp {} "$source/app/deps/work/sources/" \;
fi

for dependency in sdl dav1d ffmpeg; do
  "app/deps/$dependency.sh" "$host" native static
done
deps="$source/app/deps/work/install/$host-native-static"
if [[ -n "${OMNICAST_LIBUSB_PREFIX:-}" ]]; then
  libusb="$OMNICAST_LIBUSB_PREFIX"
  cp -R "$libusb/include/libusb-1.0" "$deps/include/"
  cp "$libusb/lib/libusb-1.0.a" "$deps/lib/"
  awk -v prefix="$deps" '/^prefix=/{print "prefix=" prefix; next} {print}' \
    "$libusb/lib/pkgconfig/libusb-1.0.pc" > "$deps/lib/pkgconfig/libusb-1.0.pc"
else
  app/deps/libusb.sh "$host" native static
fi
unset PKG_CONFIG_PATH
export PKG_CONFIG_LIBDIR="$deps/lib/pkgconfig"
meson setup "$work/build" \
  -Dc_args="-I$deps/include" -Dc_link_args="-L$deps/lib" \
  --buildtype=release --strip -Db_lto=true -Dcompile_server=false -Dportable=true -Dstatic=true
ninja -C "$work/build" app/scrcpy
mkdir -p "$output"
cp "$work/build/app/scrcpy" "$output/omnicast-mirror"
# Stage the self-built client and its matching server for npm start and packaging.
platform=$(node -p "process.platform + '-' + process.arch")
tools="$root/.cache/engines/$platform/tools"
mkdir -p "$tools"
server_sha=764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536
verify_server() { node -e 'const fs=require("node:fs"), c=require("node:crypto"); process.exit(c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex")===process.argv[2]?0:1)' "$1" "$server_sha"; }
if [[ ! -f "$tools/scrcpy-server" ]] || ! verify_server "$tools/scrcpy-server"; then
  curl --fail --silent --show-error --location --retry 3 -o "$work/server" \
    https://github.com/Genymobile/scrcpy/releases/download/v5.0.1/scrcpy-server-v5.0.1
  verify_server "$work/server"
  cp "$work/server" "$tools/scrcpy-server"
fi
cp "$output/omnicast-mirror" "$tools/omnicast-mirror"
printf '%s\n' "$tools/omnicast-mirror"

#!/usr/bin/env bash
# Run the native C tests of the OmniCast mirror client.
#
# The engine build is a release build, and upstream scrcpy only builds its
# tests in a debug build, because a release build compiles the assertions
# out and the tests are made of assertions. This script builds the tests on
# their own, with the assertions on, and runs them.
#
# The dependency sources and their builds are cached in the output directory,
# so the tests are quick after the first run.
#
# Usage:
#   scripts/test-mirror-native.sh
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
upstream="$root/third_party/scrcpy"
revision=$(git -C "$root" ls-files -s third_party/scrcpy | awk '{print $2}')
git -C "$upstream" cat-file -e "$revision:app/src/main.c"

output="$root/.cache/mirror-source/$(uname -s)-$(uname -m)"
archives="$output/source/app/deps/work/sources"
installs="$output/source/app/deps/work/install"
# Upstream FFmpeg does not support source directories whose paths contain spaces.
work=$(mktemp -d /tmp/omnicast-tests.XXXXXXXX)
trap 'rm -rf "$work"' EXIT

case $(uname -s) in
  Darwin) host=macos; export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-13.0}" ;;
  Linux) host=linux ;;
  *) echo 'Use a Mac or Linux to test the native client.' >&2; exit 1 ;;
esac

if ! command -v wget >/dev/null; then
  wget() { curl --fail --silent --show-error --location --retry 3 "$1" --output "$3"; }
  export -f wget
fi

source="$work/source"
mkdir -p "$source"
git -C "$upstream" archive "$revision" | tar -xf - -C "$source"
cp -R "$root/native/." "$source/"
patch -s -d "$source" -p1 < "$root/scripts/omnicast-mirror.patch"
cd "$source"

# The dependency sources and their builds are taken from the cache of the
# engine build, so the tests do not download or compile anything twice.
mkdir -p "$archives" "$installs" "$source/app/deps/work/sources"
find "$archives" -maxdepth 1 -type f -exec cp {} "$source/app/deps/work/sources/" \;
deps="$source/app/deps/work/install/$host-native-static"
if [[ -d "$installs/$host-native-static" ]]; then
  mkdir -p "$source/app/deps/work/install"
  cp -R "$installs/$host-native-static" "$source/app/deps/work/install/"
fi
# The cached install carries the prefix of the build that made it, and that
# directory is gone by now. Every .pc file is rewritten to point at the
# install of this build, so that pkg-config finds the libraries.
for pc in "$deps"/lib/pkgconfig/*.pc; do
  [[ -f "$pc" ]] || continue
  awk -v prefix="$deps" '/^prefix=/{print "prefix=" prefix; next} {print}' \
    "$pc" > "$pc.tmp" && mv "$pc.tmp" "$pc"
done

# A dependency that is not cached yet is built here, so that the tests can be
# run on their own.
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
  rm -f "$deps/lib/libusb-1.0.a"
  cp -R "$libusb/include/libusb-1.0" "$deps/include/"
  cp "$libusb/lib/libusb-1.0.a" "$deps/lib/"
  chmod u+w "$deps/lib/libusb-1.0.a"
  awk -v prefix="$deps" '/^prefix=/{print "prefix=" prefix; next} {print}' \
    "$libusb/lib/pkgconfig/libusb-1.0.pc" > "$deps/lib/pkgconfig/libusb-1.0.pc"
else
  app/deps/libusb.sh "$host" native static
fi

# VA-API and DRM headers come from the Linux SDK, as in the upstream release.
system_pc=
if [[ "$host" == linux ]]; then
  system_pc="$work/system-pkgconfig"
  mkdir -p "$system_pc"
  for lib in libdrm libva libva-drm; do
    ln -sf "$(pkg-config --variable=pcfiledir "$lib")/$lib.pc" "$system_pc/"
  done
fi
unset PKG_CONFIG_PATH
export PKG_CONFIG_LIBDIR="$deps/lib/pkgconfig${system_pc:+:$system_pc}"
meson setup "$work/build" \
  -Dc_args="-I$deps/include" -Dc_link_args="-L$deps/lib" \
  --buildtype=debug -Dcompile_server=false -Dportable=true -Dstatic=true \
  -Dtests=true
ninja -C "$work/build"
meson test -C "$work/build" --print-errorlogs

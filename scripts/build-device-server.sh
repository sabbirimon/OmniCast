#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
revision=$(git -C "$root" rev-parse :third_party/scrcpy)
git -C "$root/third_party/scrcpy" archive "$revision" server | tar -xf - -C "$stage"
cd "$stage"
git apply --include='server/*' "$root/scripts/omnicast-mirror.patch"
mkdir build_manual
ANDROID_PLATFORM="${ANDROID_PLATFORM:-37.0}" ANDROID_BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-37.0.0}" bash server/build_without_gradle.sh
cp build_manual/scrcpy-server "$root/engine/android/omnicast-server"

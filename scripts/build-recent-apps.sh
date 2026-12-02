#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Library/Android/sdk"}}
d8=${D8:-"$sdk/build-tools/36.1.0/d8"}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
javac --release 8 -g:none -d "$work" "$root/engine/android/RecentApps.java"
"$d8" --release --min-api 21 --output "$work" "$work/tech/devline/omnicast/tools/RecentApps.class"
cp "$work/classes.dex" "$root/src/android-tools/recent-apps.dex"

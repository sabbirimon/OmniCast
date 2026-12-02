#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Library/Android/sdk"}}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/classes" "$work/dex"
javac --release 8 -g:none -cp "$sdk/platforms/android-36/android.jar" -d "$work/classes" "$root/src/vendor/callvault/VoipCapture.java"
"$sdk/build-tools/36.1.0/d8" --release --min-api 34 --lib "$sdk/platforms/android-36/android.jar" --output "$work/dex" "$work/classes/tech/devline/omnicast/tools/"*.class
cp "$work/dex/classes.dex" "$root/src/android-tools/voip-capture.dex"

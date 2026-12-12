#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "$0")/.." && pwd)"
android_dir="$project_dir/android"
boring_dir="$android_dir/app/src/main/cpp/boringssl"
boring_revision="a2f9a2474d0703e6ac3111a07129ead7c5aa8245"

mkdir -p "$boring_dir" "$project_dir/.cache" "$project_dir/dist"
if [[ ! -f "$boring_dir/CMakeLists.txt" ]]; then
  archive="$project_dir/.cache/boringssl-$boring_revision.tar.gz"
  curl --fail --show-error --silent --location --retry 3 \
    "https://codeload.github.com/google/boringssl/tar.gz/$boring_revision" -o "$archive"
  tar -xf "$archive" --strip-components=1 -C "$boring_dir"
fi

cd "$android_dir"

# The build needs to know where the Android SDK is. Gradle reads it from
# `local.properties`, and that file is not in the tree because it holds a
# path to the machine that built it. So it is written here from
# `ANDROID_HOME`, and the build stops with a clear message when that is
# not set either.
if [[ ! -f local.properties ]]; then
  sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  if [[ -z "$sdk" ]]; then
    echo "The Android SDK was not found." >&2
    echo "Set ANDROID_HOME to the folder that holds the SDK, and run this again." >&2
    echo "On a Mac it is usually \$HOME/Library/Android/sdk." >&2
    exit 1
  fi
  printf 'sdk.dir=%s\n' "$sdk" > local.properties
fi

if [[ -n "${OMNICAST_GRADLE:-}" ]]; then
  "$OMNICAST_GRADLE" --console=plain assembleDebug
else
  ./gradlew --console=plain assembleDebug
fi
cp app/build/outputs/apk/debug/app-debug.apk "$project_dir/dist/OmniCast-Mobile-debug.apk"
printf '%s\n' "$project_dir/dist/OmniCast-Mobile-debug.apk"

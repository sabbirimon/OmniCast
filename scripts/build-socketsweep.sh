#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Library/Android/sdk"}}
ndk=${NDK:-"$sdk/ndk/28.2.13676358"}
case "$(uname -s)" in Darwin) host=darwin-x86_64;; Linux) host=linux-x86_64;; *) echo 'Build on macOS or Linux with Android NDK 28.';exit 1;; esac
for abi in arm64-v8a armeabi-v7a x86_64 x86; do
  case "$abi" in arm64-v8a) target=aarch64-linux-android;; armeabi-v7a) target=armv7a-linux-androideabi;; x86_64) target=x86_64-linux-android;; x86) target=i686-linux-android;; esac
  output="$root/src/android-tools/socketsweep/$abi"
  "$ndk/toolchains/llvm/prebuilt/$host/bin/${target}31-clang++" -std=c++17 -O2 -pthread -fno-exceptions -fno-rtti -DNDEBUG -D_FILE_OFFSET_BITS=64 -static-libstdc++ -o "$output.tmp" "$root/src/vendor/socketsweep/engine/daemon.cpp"
  "$ndk/toolchains/llvm/prebuilt/$host/bin/llvm-strip" "$output.tmp"
  mv "$output.tmp" "$output"
done

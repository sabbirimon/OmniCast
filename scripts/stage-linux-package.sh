#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
stage=${1:?Provide an empty staging directory}
engine=${2:?Provide the native OmniCast engine}
runtime=${3:?Choose bundled or alpine}
[[ "$runtime" == bundled || "$runtime" == alpine ]]
base="$stage/opt/omnicast"
if [[ "$runtime" == alpine ]]; then base="$stage/usr/lib/omnicast"; fi
[[ ! -e "$base" ]]
app="$base/resources/app"
mkdir -p "$app" "$base/resources/tools" "$stage/usr/bin"
if [[ "$runtime" == bundled ]]; then
  version=$(node -p "require('./package.json').devDependencies.electron")
  case $(uname -m) in
    x86_64) arch=x64; sha=0a63ce0e2b6a69d6ced7194949934b8414a6dadeca82910f88dc8720a1433269 ;;
    aarch64) arch=arm64; sha=d0f66fca246ae244b8a9e08344b1d9383534e912ef364a80c5afe6e1698705a2 ;;
    *) echo 'Unsupported Linux CPU' >&2; exit 1 ;;
  esac
  zip="electron-v$version-linux-$arch.zip"
  mkdir -p "$root/.cache"
  curl -fsSL --retry 3 "https://github.com/electron/electron/releases/download/v$version/$zip" -o "$root/.cache/$zip"
  echo "$sha  $root/.cache/$zip" | sha256sum -c -
  unzip -q "$root/.cache/$zip" -d "$base"
  mv "$base/electron" "$base/omnicast"
  printf '%s\n' '#!/bin/sh' 'exec /opt/omnicast/omnicast "$@"' > "$stage/usr/bin/omnicast"
else
  printf '%s\n' '#!/bin/sh' 'exec /usr/bin/electron /usr/lib/omnicast/resources/app "$@"' > "$stage/usr/bin/omnicast"
fi
chmod 755 "$stage/usr/bin/omnicast"
cp -R "$root/src" "$app/"
cp "$root/package.json" "$app/"
mkdir -p "$app/node_modules"
while read -r name; do
  cp -R "$root/node_modules/$name" "$app/node_modules/"
done < <(node -p "Object.keys(require('./package.json').dependencies).join('\n')")
cp "$root/assets/"*.gz "$base/resources/"
install -m 755 "$engine" "$base/resources/tools/omnicast-mirror"
install -m 644 "$root/engine/android/omnicast-server" "$base/resources/tools/scrcpy-server"
cp "$root/src/ui/omnicast.png" "$base/resources/tools/scrcpy.png"
cp "$root/third_party/scrcpy/app/data/disconnected.png" "$base/resources/tools/"
cp "$root/third_party/scrcpy/LICENSE" "$base/resources/tools/SCRCPY-LICENSE"
cp "$root/docs/SCRCPY.md" "$base/resources/tools/OmniCast-Mirror-credits.md"
install -Dm644 "$root/packaging/linux/omnicast.desktop" "$stage/usr/share/applications/omnicast.desktop"
install -Dm644 "$root/assets/omnicast.png" "$stage/usr/share/pixmaps/omnicast.png"

#!/bin/sh
set -eu
echo https://dl-cdn.alpinelinux.org/alpine/edge/testing >> /etc/apk/repositories
apk add --no-cache bash git build-base alpine-sdk sudo meson ninja pkgconf npm nodejs ffmpeg-dev sdl3-dev libusb-dev libdrm-dev libva-dev linux-headers electron
git config --global --add safe.directory /source
git config --global --add safe.directory /source/third_party/scrcpy
mkdir -p /tmp/engine /tmp/recipe dist/alpine
git -C third_party/scrcpy archive HEAD | tar -x -C /tmp/engine
cp -R native/. /tmp/engine/
patch -s -d /tmp/engine -p1 < scripts/omnicast-mirror.patch
CFLAGS="-include sys/types.h" meson setup /tmp/build /tmp/engine -Dcompile_server=false -Dportable=true -Dtests=true --buildtype=release
ninja -C /tmp/build
meson test -C /tmp/build --print-errorlogs
npm ci --omit=dev
export OMNICAST_PKGROOT=/tmp/root
bash scripts/stage-linux-package.sh "$OMNICAST_PKGROOT" /tmp/build/app/scrcpy alpine
cp packaging/linux/APKBUILD /tmp/recipe/
cd /tmp/recipe
sed -i "s/^pkgver=.*/pkgver=$(node -p "require('/source/package.json').version")/" APKBUILD
abuild-keygen -a -i -n
abuild -F -P /tmp/omnicast-packages -r
find /tmp/omnicast-packages -name 'omnicast-*.apk' -exec cp {} /source/dist/alpine/ \;
public_key=$(find /root/.config/abuild /root/.abuild -type f -name '*.rsa.pub' 2>/dev/null | head -1)
test -n "$public_key"
cp "$public_key" /source/dist/alpine/
apk add /source/dist/alpine/*.apk
/usr/lib/omnicast/resources/tools/omnicast-mirror --omnicast-capabilities | grep -Fx group-gestures-v1
ELECTRON_RUN_AS_NODE=1 electron -p 'process.arch'
apk info -L omnicast | grep 'resources/tools/scrcpy-server'

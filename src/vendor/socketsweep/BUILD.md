# SocketSweep storage helper

The engine directory contains the unmodified SocketSweep daemon and its corresponding headers. REVISION identifies the upstream revision. See LICENSE for GPLv3. The project is https://github.com/VishnuSrivatsava/SocketSweep.

Studio launches this separate helper over authorized ADB with read-only scanning and a unique secret. The desktop bridge owns the session and caches the returned tree. The New folder and Download actions use ADB independently of the scanner.

From the OmniCast repository root, run bash scripts/build-socketsweep.sh using Android NDK 28.2.13676358. For standalone reproduction, compile engine/daemon.cpp with the matching NDK target compiler for API 31, using -std=c++17 -O2 -pthread -fno-exceptions -fno-rtti -DNDEBUG -D_FILE_OFFSET_BITS=64 -static-libstdc++, and strip with that NDK's llvm-strip. Studio includes arm64-v8a, armeabi-v7a, x86_64 and x86 builds under src/android-tools/socketsweep.

Corresponding helper source, license and this build information are bundled inside the desktop app.asar.

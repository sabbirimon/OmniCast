# OmniCast app-call audio helper

The modified Java helper is an edited fork of the audio-policy setup in CallVault, which is a fork of ShizuCallRecorder. VoipAudioPolicy.kt retains the reference source. REVISION identifies the upstream revision. The modified process uses package tech.devline.omnicast.tools, an ADB stdin lifetime, and PCM output to Studio.

Copyright (C) 2026-present The CallVault Authors. OmniCast transport adaptation, 2026. See LICENSE for GPLv3-or-later and the additional terms. See NOTICE.md for upstream notices.

Build with JDK 17 or 21 and Android SDK 36. From the OmniCast source root, run bash scripts/build-voip-capture.sh. It compiles VoipCapture.java with javac --release 8 -g:none -cp ANDROID_SDK/platforms/android-36/android.jar, then converts all generated classes with SDK build-tools 36.1.0 d8 --release --min-api 34 --lib ANDROID_SDK/platforms/android-36/android.jar. The output is src/android-tools/voip-capture.dex.

The source is bundled with the desktop app under src/vendor/callvault in app.asar. To reproduce outside the repository, use the same javac and d8 commands with a temporary class/output directory. The helper requires Android 14 or later and runs as an authorized ADB shell.

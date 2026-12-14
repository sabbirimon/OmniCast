# OmniCast release notes

## 2.1.5 community release · December 14, 2026

The desktop update adds real model-photo fallback, live hardware gauges, saved settings per phone, parallel downloads with audio/video merging, multi-destination streaming and a Ghostty terminal. Call and meeting recordings include the source, UTC time and file serial. The Call library supports phone copies, editing, renaming and moving computer recordings to Trash. App lock is optional and supports offline PIN recovery.

| Distribution | Build and installation |
| --- | --- |
| macOS | Intel and Apple silicon archives. The Intel app and terminal ran locally. macOS app bundles are ad hoc signed. |
| Windows | x64 and ARM64 portable apps. The optional Bluetooth calling MSIX requires Windows 11 24H2 or later, a hands-free-capable phone and a trusted publisher. |
| Linux | Debian 13 DEB and Enterprise Linux 10 RPM for amd64 and arm64. EL10 uses EPEL. Alpine edge uses a musl-native APK and Alpine Electron on x86_64 and aarch64. Installation checks passed on all four Linux runners. |
| Mobile | Android debug APK and iOS sideload IPA. iOS requires appropriate signing and provisioning. HarmonyOS diagnostics and terminal use authorized HDC. |

The community signing identity is self-issued. Its public certificate can verify the exported SHA-256 manifest and signed Windows packages. Apple Developer ID notarization and Windows publisher reputation have separate requirements. GitHub hosts the installers in Releases → Assets. The SHA256SUMS signature covers each listed artifact. The manifest includes build directories. When checking an individual download, compare its SHA-256 digest with the entry bearing the same filename. [Community certificate](signing/omnicast-community.pem)

To verify the manifest, download `SHA256SUMS` and `SHA256SUMS.sig` from the release, then use the publisher certificate from the project website.

```sh
openssl x509 -in omnicast-community.pem -pubkey -noout > omnicast-public.key
openssl dgst -sha256 -verify omnicast-public.key -signature SHA256SUMS.sig SHA256SUMS
```

[Validation results and performance measurements](STATUS.md) · [Remaining release checks](PLAN.md)

---

## OmniCast 2.1.1 Preview

- **Desktop builds** for Intel macOS, Windows x64, and Linux x64. Extract the full archive, then open OmniCast. The builds include Android Debug Bridge and official scrcpy 5.1.
- **Mobile build** for ARM Android 8+. The debug APK is an Android controller for USB OTG and wireless pairing. It uses its own matched scrcpy client and server.
- **Desktop Android controls** include a customizable pad, three-button navigation, virtual keyboard and dial pad, toggleable notifications, and Quick Settings shortcuts.
- **ADB tools** include an interactive device shell, recovery and diagnostic actions, screenshot export, and a searchable command guide.
- **Wireless manager** discovers local ADB services, pairs by six-digit code or QR, and manages connection addresses.
- **Settings** include opt-in keep awake, screen-off mirroring, game input, video quality, hardware or software decoding, and reconnect preferences. Advanced capture offers virtual displays and a Linux webcam sink.

Download and compare the SHA-256 checksums if needed. [Validation notes](https://github.com/sabbirimon/OmniCast/blob/main/docs/STATUS.md)

# OmniCast Mobile for iPhone and iPad

This standalone iOS 16+ app and ReplayKit broadcast upload extension share the device screen with OmniCast Studio on the same network. The person holding the device starts and ends the broadcast. The Android controller APK is a separate application.

## Build

Open **OmniCastMobile.xcodeproj** in Xcode with an iOS SDK. Choose your Apple development team for both targets. Set the project build settings `OMNICAST_BUNDLE_ID` and `OMNICAST_APP_GROUP` to identifiers registered with that team. Enable the same App Group for the app and the Broadcast extension. Run the **OmniCastMobile** scheme on an iPhone or iPad to exercise system-wide capture.

## Sideload the IPA

Download the device IPA from the [iOS sideload preview](https://github.com/sabbirimon/OmniCast/releases/tag/ios-sideload-1). Re-sign it with an Apple development profile for your iPhone or iPad using a signer that retains embedded extensions. Keep **Broadcast.appex** when prompted, and provision the same OmniCast App Group in both targets. If the signer cannot provision the group, follow the Xcode build instructions above using a team with App Groups capability. The release IPA is ad-hoc code signed for re-signing. Installation and ReplayKit require a physical device running iOS or iPadOS 16 or later.

## Mirror the device

1. In Studio, open **Group control → Receive a phone screen over Wi-Fi**. Select the computer’s LAN address and create a pairing link.
2. Scan the QR with the iOS Camera app, or paste the link into OmniCast Mobile. Allow local network access if prompted.
3. Tap the broadcast button and choose **Start Broadcast**. The iOS screen appears beside the Android wall. Use Control Center to end sharing, or select **Stop receiver** in Studio.

The link pairs one broadcast and expires after three minutes. Studio binds the selected network interface and uses TLS with a per-receiver certificate. The extension checks its SHA-256 fingerprint before sending the single-use pairing token or any screen frames. The extension sends JPEG video frames up to 960 pixels on the long edge. The iOS tile is view-only and carries no microphone or app audio.

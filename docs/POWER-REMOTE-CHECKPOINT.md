# Studio power and remote support checkpoint

The r4 preview adds RustDesk ID connections and power controls to Studio. Open **Remote computer** to read the local RustDesk ID or enter a partner ID. RustDesk manages the session password and approval. Settings saves the preferred method across launches.

The Devices page offers **Return to normal boot** when ADB or fastboot exposes a supported rescue mode. Studio checks the selected transport again after confirmation. Duplicate fastboot serials and devices with unreadable boot modes have no command buttons. Apple DFU and Qualcomm 9008 show physical recovery guidance. In normal Android, the R7 safe-mode dialog can open the handset power menu for local confirmation.

Wireless discovery matches advertisements against active routes, hardware serials, saved aliases and the wireless debugging ID reported over USB. An unmatched advertisement displays its service name. The advertised address remains visible.

## Verification

The desktop suite passes 85 tests. The Electron UI recognized the USB R7, opened its safe-mode guide, read the installed RustDesk ID, switched between RDP and VNC, and preserved the selected method across reload. Automated tests cover plain reboot requests for each supported rescue mode, duplicate fastboot serials, stale probes and wireless name matching.

The installed Intel Mac app opened the new controls, and an attended RustDesk connection from the Mac reached a disposable Android emulator. The emulator displayed an incoming request and offered Disconnect after approval. The Electron UI also rejected a stale transport and showed the boot recovery buttons and missing-fastboot guidance with test data. The emulator stayed in Android during the recovery command and exposed no recovery transport.

All four desktop archives passed architecture and integrity checks. Their packaged sources matched the r4 commit, both Mac bundles passed code-signature verification, and GitHub reported matching SHA-256 digests for all eight release assets. [Download the r4 preview](https://github.com/sabbirimon/OmniCast/releases/tag/v2.1.4-r4)

## Hardware follow-up

Verify recovery, bootloader and fastbootd round trips on a spare physical handset with a working exit procedure. Verify physical Apple DFU and Qualcomm 9008 detection. The mobile artifacts in this release come from the existing Android and iOS companion builds.

# Studio power and remote support checkpoint

The Devices page now exposes wake, power off and reboot requests on authorized Android connections. The available commands change in recovery, sideload and fastboot. Studio polls the local fastboot executable and USB mode identifiers. Apple DFU and Qualcomm 9008 provide detection only. A powered-off or fully frozen phone needs its physical buttons.

Remote computer now offers RustDesk ID connections alongside RDP and VNC. The local ID comes from installed RustDesk. RustDesk handles passwords and session approval. Settings includes a default connection method.

## Verification and next steps

The existing 79 desktop tests and three targeted power/ID tests passed. The installed RustDesk on the development Mac returned a numeric ID. No reboot or power-off command was sent to the physical R7.

Resume by running the updated Electron UI from source, testing the ID dialog and settings persistence, and exercising selected-device recovery/fastboot transitions on a spare device. Check stale selections, reconnect behavior, and missing SDK tools. Test an approved two-device RustDesk connection. Package, install, and publish the next Studio build after those checks. The current public desktop binaries predate this checkpoint.

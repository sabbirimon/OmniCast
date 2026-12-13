# Live streaming

Open **Settings → Live streaming → Sites & credentials**. Add a site, enter the public ingest server, and enter its stream key separately. Use the event-specific server and key for a scheduled LinkedIn Live event. [LinkedIn Live Studio instructions](https://www.linkedin.com/help/linkedin/answer/a564446/go-live-using-a-custom-stream-rtmp)

Choose **Remember new key** to encrypt it using the operating system’s secure storage. Otherwise the key lasts for the current app session. **Forget key** clears it. Changing the server or platform clears the previous credential. The app passes credentials to the mirror through its environment.

Assign a phone to each selected site and choose **Start assigned broadcasts**. Each phone can feed up to three destinations. To publish directly from the selected phone, use **Devices → Go live**. An ordinary mirror or call capture stays local. The broadcast panel shows the connection status of each output.

The phone encodes the media once. Each destination has an independent native worker and bounded packet queue. RTMP and RTMPS use FLV. UDP uses MPEG-TS. Other protocols and muxers depend on the libraries in the installed engine. OmniCast checks its capabilities before launch.

**Record a local copy** saves a recording alongside the live output. **Retry dropped broadcasts** retries each failed destination after 1, 2, 4, 8 and 16 seconds. When a phone disconnects, OmniCast checks for the same authorized phone after 1, 2, 4, 8, 16 and 24 seconds. Its assigned sites resume together when the phone returns over USB or Wi-Fi. A changed Wi-Fi address requires an available ADB discovery service or a new connection. Stop the broadcast or cancel a pending phone reconnect in the panel.

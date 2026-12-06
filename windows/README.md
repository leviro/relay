# Run Relay on Windows with Docker Desktop

The launcher starts the [published Relay v1.0.1 container image][release].
It requires an x64 PC that can run [Docker Desktop in Linux containers mode][docker].
For standalone installer status, see [native Windows release readiness](../docs/WINDOWS-RELEASE.md).

1. Install Docker Desktop, open it, and wait for its engine to start.
2. Download and extract the [launcher source ZIP][launcher] to a regular folder. Keep the `windows`
   folder alongside the main `compose.yaml` file.
3. Double-click **Start Relay.cmd** in the `windows` folder. The first start
   downloads the images. Relay opens [the local dashboard][dashboard] when
   all services are ready.
4. Sign in using the username and password shown in the launcher window.
   Save the password before closing the window. In the dashboard, open
   **Session** to pair WhatsApp from your phone's **Linked devices** screen.
5. To give Relay its own window and desktop icon, choose **Install app** in
   the dashboard footer or use the browser's install option in Chrome or Edge.

If Windows blocks the PowerShell file because it came from a download,
check that you downloaded the ZIP from the trusted Relay repository. Open
the ZIP's **Properties**, select **Unblock** if shown, then extract it again.

Relay uses a local-only address. Docker Desktop and your PC need to stay
running for scheduled tasks. You can stop the stack named
`leviro-relay-desktop-…` in Docker Desktop and double-click **Start Relay.cmd**
to start it again. This setup uses its own Docker volumes.

The original credentials and encryption keys are in
`%LOCALAPPDATA%\Leviro\Relay\.env`. Keep a private backup of that file.
If you change the dashboard password, use your new password for sign-in.

To update, back up that file and the Docker volumes, then run the newer
launcher from the same Windows account. To remove Relay, remove the stack in
Docker Desktop and delete the extracted launcher files. Keep the volumes and
`.env` if you plan to use them again. For permanent data removal, explicitly
delete the Relay volumes and `%LOCALAPPDATA%\Leviro\Relay`.

If another application occupies port `3210`, release that port and start
Relay again. See the [Windows guide](https://relay.leviro.net/en/getting-started/windows/)
for troubleshooting and data locations.

[docker]: https://docs.docker.com/desktop/setup/install/windows-install/
[dashboard]: http://localhost:3210
[release]: https://github.com/leviro/relay/releases/tag/v1.0.1
[launcher]: https://github.com/leviro/relay/archive/9a03243772bb43ab661506d125c1fdb3155757cc.zip

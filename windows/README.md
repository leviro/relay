# Run Relay on Windows

This preview starts Relay v1.0.1 on your PC. It requires an x86-64 Windows
PC that can run [Docker Desktop in Linux containers mode][docker].

1. Install Docker Desktop, open it, and wait for its engine to start.
2. Extract the Relay source ZIP to a regular folder. Keep the `windows`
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

[docker]: https://docs.docker.com/desktop/setup/install/windows-install/
[dashboard]: http://localhost:3210

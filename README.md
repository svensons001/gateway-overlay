# OpenClaw Gateway Chat

A small Linux desktop wrapper for the existing OpenClaw Control UI. It supports a direct Gateway URL or an SSH tunnel, without an OpenClaw plugin or relay. The SSH tunnel starts only after you submit a connection and ends when its Gateway window closes or the app quits. It never asks for or stores a Gateway token.

## Build an AppImage

Requirements: Node.js 20+, npm, and an x86_64 Linux build host.

```sh
npm install
npm run dist:appimage
```

The AppImage is named `OpenClaw-Gateway-Chat-0.8.2-x86_64.AppImage` and is written to `../../artifacts/clowy-gateway-desktop/0.8.2/` relative to this project.

## Connect directly

Select **Direkt** and enter your own Control UI URL. No Gateway address is preconfigured.

## Connect through SSH

Select **SSH-Tunnel** and fill in the SSH server, username, SSH port, Gateway host and port as seen from the SSH server, and a free local port. All connection fields start blank; placeholder examples are hints only.

The tunnel is created by the system OpenSSH client, not a bundled SSH library. OpenSSH therefore uses the normal `~/.ssh/config`, private-key files, and SSH agent. An optional SSH password can be entered for that connection attempt; a short-lived local askpass bridge passes it from memory to OpenSSH without putting it in command-line arguments or saved settings.

On first connection, the app scans and displays the server host-key SHA-256 fingerprint. Compare it with a trusted source before ticking the confirmation box. The selected key is stored in an app-specific OpenSSH known-hosts file; a changed fingerprint requires another explicit review and confirmation. The host-key confirmation is distinct from authorizing a client public key in the SSH server's `authorized_keys`.

The local forward binds only to `127.0.0.1`. Closing the OpenClaw Gateway window closes the on-demand SSH tunnel. The app waits until OpenSSH confirms that the local forward is listening before opening the Gateway window. Connection failures are surfaced in the setup window or a dialog instead of leaving a silent dark Gateway window.

## Authentication and data

The OpenClaw Gateway UI opens in a persistent, app-specific Chromium profile. Complete any required Gateway/Control UI pairing in that window once; the app keeps that browser session for subsequent launches. The app does not reuse another browser's cookies or provide token fields. Connection settings contain only hostnames and ports and are saved under Electron's user-data directory. The first 0.3.0 launch clears connection settings from earlier prototypes. The SSH account password is never persisted.

The app uses Electron context isolation and disables Node integration for the Gateway page. On Linux it disables only the SUID sandbox helper (which cannot be root-owned inside a user-built AppImage); Chromium's user-namespace sandbox remains enabled. External links open in the system browser.

## Limitations

- Linux x86_64 AppImage only.
- No connection profiles or tray icon.
- The OpenClaw Gateway UI may still require its normal pairing/authentication flow.

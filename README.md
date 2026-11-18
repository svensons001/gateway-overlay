# Clowy Gateway Desktop

A small Linux desktop wrapper for the existing OpenClaw Control UI. It supports a direct Gateway URL or an SSH tunnel, without an OpenClaw plugin or relay. It never asks for or stores a Gateway token.

## Build an AppImage

Requirements: Node.js 20+, npm, and an x86_64 Linux build host.

```sh
npm install
npm run dist:appimage
```

The AppImage is written to `../../artifacts/clowy-gateway-desktop/0.4.0/` relative to this project.

## Connect directly

Select **Direkt** and enter your own Control UI URL. No Gateway address is preconfigured.

## Connect through SSH

Select **SSH-Tunnel** and fill in the SSH server, username, SSH port, Gateway host and port as seen from the SSH server, and a free local port. All connection fields start blank; placeholder examples are hints only.

An optional SSH account password can be entered for that connection attempt. It is held in memory only and is not written to settings, logs, or command-line arguments. Alternatively, the app can use an already-unlocked SSH key exposed through `SSH_AUTH_SOCK`.

On first connection, the app displays the server host-key SHA-256 fingerprint. Compare it with a trusted source before ticking the confirmation box. The accepted fingerprint is stored locally per SSH host and port; a changed fingerprint requires another explicit review and confirmation. The host-key confirmation is distinct from authorizing a client public key in the SSH server's `authorized_keys`.

The local forward binds only to `127.0.0.1`. Closing the Gateway window closes the tunnel. The built-in SSH transport does not read OpenSSH host aliases from `~/.ssh/config`; enter the server host and user separately.

After the Gateway page opens, a small **Zum Chat-Frontend** button is available inside the page. It navigates to the Control UI's `/chat` route (also preserving a configured base path). It does not skip Gateway authentication or device pairing; complete those through the normal Control UI flow.

## Authentication and data

The Gateway UI opens in a persistent, app-specific Chromium profile. Complete any required Gateway/Control UI pairing in that window once; the app keeps that browser session for subsequent launches. The app does not reuse another browser's cookies or provide token fields. Connection settings contain only hostnames and ports and are saved under Electron's user-data directory. The first 0.3.0 launch clears connection settings from earlier prototypes. The SSH account password is never persisted.

The app uses Electron context isolation and disables Node integration for the Gateway page. On Linux it disables only the SUID sandbox helper (which cannot be root-owned inside a user-built AppImage); Chromium's user-namespace sandbox remains enabled. External links open in the system browser.

## Limitations

- Linux x86_64 AppImage only.
- No connection profiles or tray icon.
- The Gateway UI may still require its normal pairing/authentication flow.

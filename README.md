# Clowy Gateway Desktop

A minimal Linux desktop wrapper for the existing OpenClaw Control UI. It supports a direct Gateway URL or an SSH local forward. It does not require an OpenClaw plugin or relay and it never asks for or stores a Gateway token.

## Build an AppImage

Requirements: Node.js 20+, npm, and an x86_64 Linux build host.

```sh
npm install
npm run dist:appimage
```

The AppImage is written to `../../artifacts/clowy-gateway-desktop/0.2.0/` relative to this project. Make it executable and launch it:

```sh
chmod +x Clowy-Gateway-0.2.0-x86_64.AppImage
./Clowy-Gateway-0.2.0-x86_64.AppImage
```

## Connect directly

Select **Direkt** and enter your own Control UI URL (for example `http://gateway.local:18789`). The app has no preconfigured Gateway address.

## Connect through SSH

Select **SSH-Tunnel** and enter all connection details: SSH destination (for example `user@gateway` or an alias from `~/.ssh/config`), SSH port, Gateway host/port as seen from the SSH server, and a free local port. The fields start blank; the examples are hints only. The app starts:

```sh
ssh -N -T -o BatchMode=yes -o ExitOnForwardFailure=yes -L 127.0.0.1:LOCAL_PORT:GATEWAY_HOST:GATEWAY_PORT SSH_TARGET
```

SSH uses the user's normal key, agent and known-host configuration. Verify/accept the host key in a terminal first and ensure the SSH key is available without an interactive passphrase prompt (for example via ssh-agent). Host-key checking is not disabled. Closing the Gateway window closes the tunnel.

## Authentication and data

The Gateway UI opens in a persistent, app-specific Chromium profile. Complete any required Gateway/Control UI pairing in that window once; the app keeps that browser session for subsequent launches. The app does not reuse another browser's cookies, import credentials, or provide token fields. Connection settings contain only hostnames, ports and the URL, and are saved under Electron's user-data directory. This neutral release clears connection details saved by the earlier personal prototype on first launch. No private key or SSH password is copied or stored by the app.

The SSH forward listens only on `127.0.0.1`. The app uses Electron context isolation and disables Node integration for the Gateway page. On Linux it disables only the SUID sandbox helper (which cannot be root-owned inside a user-built AppImage); Chromium's user-namespace sandbox remains enabled. External links open in the system browser.

## Limitations of this first prototype

- Linux x86_64 AppImage only.
- SSH requires the system `ssh` executable.
- No connection profiles, tray icon, or automatic SSH key setup.
- The current Gateway page may still require its normal pairing/authentication flow.

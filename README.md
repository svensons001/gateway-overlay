# Clowy Desktop

Clowy Desktop opens either the OpenClaw Gateway Control UI or the ClawClip Core UI in a sandboxed Electron window. For remote services it can create an on-demand SSH local forward with the host's OpenSSH client. The ClawClip Core remains a separate service; its OpenClaw plugin remains installed on the Gateway host and accesses the Core API there.

## Build an AppImage

Requirements: Node.js 20+, npm, and an x86_64 Linux build host.

    npm ci
    npm run dist:appimage

The artifact is named Clowy-Desktop-0.8.3-x86_64.AppImage and is written to ../../artifacts/clowy-gateway-desktop/0.8.3/ relative to this project.

## OpenClaw Gateway

Select OpenClaw Gateway, then choose Direkt or SSH-Tunnel. Direct mode opens the supplied HTTP(S) Control UI URL. SSH mode forwards the selected Gateway host/port as seen from the SSH server and binds the local port only to 127.0.0.1. The existing Gateway pairing/authentication flow runs inside the Gateway window.

## ClawClip Core

Select ClawClip Core. Direct mode accepts loopback addresses only, e.g. http://127.0.0.1:4317/. For a Core on a separate host, select SSH-Tunnel. The remote destination is fixed to 127.0.0.1 on that SSH host, with Core port 4317 by default; the local forward binds only to 127.0.0.1.

Before opening the Core window, the desktop app checks the Core health endpoint through the chosen connection. The app does not install or enable the OpenClaw plugin, migrate the Core, or manage its credentials. Human login and authorization remain the Core's responsibility. The agent plugin and Core integration credential stay on their Gateway/Core host. Proposal/review functions appear only when that host has the matching Core schema/API and plugin deployment.

## SSH authentication and host-key verification

The tunnel uses the system OpenSSH client, not a bundled SSH library. It honors the user's normal SSH configuration, key files, and SSH agent. An optional SSH account password may be entered for one connection attempt; a local askpass bridge passes it to OpenSSH through a private Unix socket without putting it in arguments or saved settings. The password is cleared after the attempt and never persisted.

Before first connection, the app scans and displays the server's SHA-256 host-key fingerprint. Independently verify it with a trusted source before confirming. The confirmed public host key is stored in this app's private known-hosts file; a changed key requires another explicit review. Never accept a fingerprint solely because the app displayed it.

SSH uses StrictHostKeyChecking=yes and only the app-pinned host keys. The local forward is loopback-only, and the tunnel ends when its service window closes or the app quits. SSH private keys, passwords, Gateway tokens, and Core reviewer credentials are not bundled in the AppImage.

## Authentication and data

The Gateway UI and ClawClip Core use separate persistent Electron profiles to avoid sharing browser cookies. Complete the relevant Gateway pairing or Core reviewer login in its own window. The app never places auth tokens in the URL or settings. Connection settings and pinned host keys are stored under Electron's user-data directory with restrictive file modes.

The app uses Electron context isolation and disables Node integration for remote pages. On Linux it disables only the SUID sandbox helper (which cannot be root-owned inside a user-built AppImage); Chromium's user-namespace sandbox remains enabled. External links open in the system browser.

## Limitations

- Linux x86_64 AppImage only.
- Requires the system OpenSSH client for tunnel mode.
- ClawClip Core must be separately deployed and reachable on loopback at the SSH destination.
- This is a desktop transport/UI client, not a production deployment manager or plugin installer.
- Core proposal/review access is unavailable until matching migrations, reviewer identity, grants, and Gateway plugin configuration are deployed.

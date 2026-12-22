# Clowy Desktop AppImages

This source builds two independent Linux x86_64 applications. Each application has one fixed service target and its own configuration, host-key pins, browser profile and OpenSSH tunnel lifecycle.

| AppImage | Service | Direct mode | SSH tunnel target |
| --- | --- | --- | --- |
| Clowy Gateway | OpenClaw Gateway Control UI | HTTP(S) Gateway URL | Gateway host and port as seen by the SSH server (default port 18789) |
| Clowy ClawClip | ClawClip Core reviewer UI | Local loopback Core URL | Fixed to 127.0.0.1 on the SSH server (default port 4317) |

Neither app can switch to or open the other service. Both use the operating-system OpenSSH client (`ssh` and `ssh-keyscan`); they do not bundle a second SSH implementation or credentials.

## Build

Requirements: Node.js 20+, npm, x86_64 Linux build host, and the system OpenSSH client for tunnel mode.

    npm ci
    npm run dist:gateway
    npm run dist:clawclip

To build both in sequence:

    npm run dist:appimages

Artifacts are written to separate directories:

- `../../artifacts/clowy-gateway/0.8.7/Clowy-Gateway-0.8.7-x86_64.AppImage`
- `../../artifacts/clowy-clawclip/0.8.7/Clowy-ClawClip-0.8.7-x86_64.AppImage`

The two electron-builder configurations set unique application IDs, names, icons and package product IDs. The source defaults to the Gateway app for `npm start`; run `npm run start:clawclip` to develop the ClawClip variant.

## OpenClaw Gateway app

The app opens only the OpenClaw Control UI. Direct mode defaults to `https://chatoc.sven79.de/`. SSH mode forwards the configured Gateway host and port as seen by the SSH server to a loopback-only local port. Gateway pairing and authentication happen in the Gateway window as the current operating-system user.

### 0.8.7 Gateway UI refresh

Before loading the Gateway UI, the app clears the Electron HTTP cache and the Gateway origin's service-worker/Cache Storage data. This prevents stale Control UI assets from surviving an independently upgraded Gateway. Cookies and LocalStorage are retained so existing login/pairing state is not discarded.

## ClawClip app

The app opens only the ClawClip Core reviewer UI at `/review`. Direct mode is restricted to loopback (default `http://127.0.0.1:4317/`). For remote Core access, SSH mode forwards to `127.0.0.1:4317` on the SSH server; the Core must listen on loopback there and expose its reviewer UI. Before opening the UI, the app checks `/healthz` and `/review`, and reports a clear diagnostic when the Core lacks the reviewer routes. The app does not install or enable the OpenClaw plugin, migrate Core data, or manage credentials.

## OpenSSH and host-key safety

Both apps use system OpenSSH and the current user's SSH configuration, key files and SSH agent. An optional SSH account password is used only for one connection attempt through a private local Askpass socket; it is never saved or placed in process arguments. No SSH account, private key, password, Gateway token or Core reviewer credential is bundled.

Before the first SSH connection, each app displays the server's SHA-256 host-key fingerprint. Independently verify it with a trusted source before confirming. The confirmed public host key is stored in that app's private known-hosts data. OpenSSH uses strict host-key checking against only those app-pinned keys. The local forward binds to `127.0.0.1` and stops when the service window closes or the app exits.

Gateway and ClawClip settings, pinned host keys and Electron browser profiles are stored in separate per-product user-data directories. A first launch of either split app starts with a fresh product-specific profile; the legacy combined app's data is not shared between them.

## Runtime security and limits

- Remote pages run with context isolation, Node integration disabled and Electron sandboxing enabled.
- External links open in the system browser.
- Linux AppImages disable only Electron's SUID sandbox helper; Chromium's user-namespace sandbox remains enabled.
- Linux x86_64 AppImages only. Tunnel mode requires the system `openssh-client` package.
- ClawClip Core must be deployed separately. The desktop app is a human UI/transport client, not a Core or plugin deployment manager.

## Copilot issue dispatch

Maintainers can inspect the repository's Actions tab to check the status of Copilot issue dispatch workflow runs.

## License

Dual-licensed — choose either:

- [PolyForm Noncommercial License 1.0.0](LICENSE) — free for noncommercial use; commercial use requires separate permission from the copyright holder.
- [MIT License](LICENSE-MIT) — permissive alternative.

Copyright (c) 2026 Sven Hotzkow. Dependencies retain their own licenses.

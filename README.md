# Clowy Gateway AppImage

Standalone Linux x86_64 desktop client for the OpenClaw Gateway Control UI.

## Build

Requirements: Node.js >=22.12.0, npm, x86_64 Linux and the system OpenSSH client for tunnel mode.

    npm ci
    npm run dist:appimage

Output: `release/0.8.6/Clowy-Gateway-0.8.6-x86_64.AppImage`.

## Connection

Direct mode opens the HTTP(S) Gateway URL that you configure in setup; no personal Gateway host is preconfigured. SSH mode uses system OpenSSH and the user's SSH configuration (including host aliases and ProxyJump/ProxyCommand routes; the default port 22 leaves the configured SSH port intact) for host-key discovery and tunnel setup. It forwards the Gateway host and port as seen by the SSH server to a loopback-only local port. The app contains no SSH credentials or Gateway token.

The first SSH connection displays the server's SHA-256 host-key fingerprint. Independently verify it before confirming. OpenSSH enforces strict checking against only the exact key selected for this connection; other saved host pins cannot authorize it. An optional account password is used only for direct SSH connections through a private local Askpass socket. Password authentication is disabled whenever ProxyJump or ProxyCommand is configured, because OpenSSH does not let the app distinguish all forwarded Askpass prompts safely; use SSH keys or an agent for these routes.

Configuration, pinned keys and the Electron profile are stored in the Gateway app's own user-data directory. Gateway pairing and authentication happen in the Control UI. This app does not provide ClawClip Core functions.

## License

If this change is merged, the repository version from that merge onward will be licensed under the PolyForm Noncommercial License 1.0.0; see [LICENSE](./LICENSE). This is source-available, not an OSI-approved Open Source license. Commercial use requires a separate paid commercial license; contact Sven Hotzkow at svensons001@gmail.com. PolyForm Noncommercial also permits use by the organization types listed in the license regardless of funding source; see the license for exact scope.

Earlier revisions retain any rights granted under their then-applicable license. This change does not revoke rights already granted; versions previously offered under MIT remain under their existing MIT grants.

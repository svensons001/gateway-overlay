const { app, BrowserWindow, Menu, ipcMain, shell } = require("electron");
const { Client } = require("ssh2");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");

let setupWindow = null;
let gatewayWindow = null;
let tunnelClient = null;
let tunnelServer = null;
const pendingHostKeyConfirmations = new Map();

const setupFile = path.join(__dirname, "setup.html");
const preloadFile = path.join(__dirname, "preload.js");
const gatewayPreloadFile = path.join(__dirname, "gateway-preload.js");
const configFile = () => path.join(app.getPath("userData"), "connection.json");
const knownHostsFile = () => path.join(app.getPath("userData"), "known-hosts.json");

function defaultConfig() {
  return {
    mode: "direct", directUrl: "", sshHost: "", sshUser: "", sshPort: "",
    remoteHost: "", gatewayPort: "", localPort: ""
  };
}

function readConfig() {
  try {
    const stored = JSON.parse(fs.readFileSync(configFile(), "utf8"));
    if (stored.settingsVersion !== 3) {
      const defaults = defaultConfig();
      fs.writeFileSync(configFile(), JSON.stringify({ settingsVersion: 3, ...defaults }, null, 2), { mode: 0o600 });
      return defaults;
    }
    return normalizeConfig(stored);
  } catch {
    return defaultConfig();
  }
}

function normalizeConfig(config) {
  const numberOrBlank = value => value === "" || value == null ? "" : Number(value);
  return {
    mode: config.mode === "ssh" ? "ssh" : "direct",
    directUrl: String(config.directUrl || "").trim(),
    sshHost: String(config.sshHost || "").trim(),
    sshUser: String(config.sshUser || "").trim(),
    sshPort: numberOrBlank(config.sshPort),
    remoteHost: String(config.remoteHost || "").trim(),
    gatewayPort: numberOrBlank(config.gatewayPort),
    localPort: numberOrBlank(config.localPort)
  };
}

function saveConfig(config) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true, mode: 0o700 });
  fs.writeFileSync(configFile(), JSON.stringify({ settingsVersion: 3, ...config }, null, 2), { mode: 0o600 });
}

function readKnownHosts() {
  try {
    const value = JSON.parse(fs.readFileSync(knownHostsFile(), "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function saveKnownHost(hostId, fingerprint) {
  const knownHosts = readKnownHosts();
  knownHosts[hostId] = fingerprint;
  fs.mkdirSync(app.getPath("userData"), { recursive: true, mode: 0o700 });
  fs.writeFileSync(knownHostsFile(), JSON.stringify(knownHosts, null, 2), { mode: 0o600 });
}

function setupMenu() {
  const template = [
    { label: "Clowy Gateway", submenu: [
      { label: "Verbindung konfigurieren…", click: openSetup },
      { type: "separator" },
      { role: "quit" }
    ] },
    { label: "Ansicht", submenu: [
      { role: "reload" }, { role: "forceReload" }, { type: "separator" },
      { role: "toggleDevTools" }, { type: "separator" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function openSetup(mode) {
  const selectMode = () => {
    if (mode && setupWindow && !setupWindow.isDestroyed()) {
      setupWindow.webContents.send("connection:select-mode", mode);
    }
  };
  if (setupWindow && !setupWindow.isDestroyed()) {
    if (setupWindow.isMinimized()) setupWindow.restore();
    setupWindow.show();
    setupWindow.focus();
    if (setupWindow.webContents.isLoading()) setupWindow.webContents.once("did-finish-load", selectMode);
    else selectMode();
    return;
  }
  setupWindow = new BrowserWindow({
    width: 760, height: 900, minWidth: 560, minHeight: 680,
    title: "Clowy Gateway verbinden",
    backgroundColor: "#10151d",
    webPreferences: { preload: preloadFile, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  if (mode) setupWindow.webContents.once("did-finish-load", selectMode);
  setupWindow.loadFile(setupFile);
  setupWindow.on("closed", () => { setupWindow = null; });
}

function openGateway(url) {
  if (gatewayWindow && !gatewayWindow.isDestroyed()) {
    gatewayWindow.loadURL(url);
    gatewayWindow.focus();
    return;
  }
  gatewayWindow = new BrowserWindow({
    width: 1440, height: 960, minWidth: 900, minHeight: 650,
    title: "Clowy Gateway",
    backgroundColor: "#10151d",
    webPreferences: { preload: gatewayPreloadFile, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  gatewayWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: "deny" };
  });
  gatewayWindow.webContents.on("did-finish-load", () => {
    if (!gatewayWindow || gatewayWindow.isDestroyed()) return;
    gatewayWindow.webContents.insertCSS(`
      #clowy-direct-connection-button {
        position: fixed !important;
        right: 20px !important;
        bottom: 20px !important;
        z-index: 2147483647 !important;
        border: 1px solid rgba(255,255,255,.18) !important;
        border-radius: 999px !important;
        padding: 12px 18px !important;
        color: #fff !important;
        background: #6d5dfc !important;
        box-shadow: 0 8px 28px rgba(0,0,0,.32) !important;
        font: 600 14px/1.2 system-ui, sans-serif !important;
        cursor: pointer !important;
      }
      #clowy-direct-connection-button:hover { background: #5948ea !important; }
      #clowy-direct-connection-button:focus-visible { outline: 3px solid #b9b2ff !important; outline-offset: 3px !important; }
    `).catch(() => {});
  });
  gatewayWindow.loadURL(url);
  gatewayWindow.on("closed", () => { gatewayWindow = null; stopTunnel(); });
}

function validPort(port) { return Number.isInteger(port) && port > 0 && port < 65536; }

function validate(config, password) {
  if (config.mode === "direct") {
    let parsed;
    try { parsed = new URL(config.directUrl); } catch { throw new Error("Bitte deine Gateway-URL eingeben, z. B. http://gateway.local:18789."); }
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Nur HTTP- oder HTTPS-Gateway-Adressen werden unterstützt.");
    if (parsed.username || parsed.password || [...parsed.searchParams.keys()].some(key => /token|auth|secret|pass|key/i.test(key))) {
      throw new Error("Bitte keine Zugangsdaten oder Tokens in der URL verwenden. Die Control UI übernimmt die Anmeldung.");
    }
    return;
  }
  if (!config.sshHost || !/^[A-Za-z0-9_.-]+$/.test(config.sshHost)) throw new Error("Bitte SSH-Servername oder IP-Adresse eintragen.");
  if (!config.sshUser || !/^[A-Za-z0-9_.-]+$/.test(config.sshUser)) throw new Error("Bitte den SSH-Benutzernamen eintragen.");
  if (!config.remoteHost || !/^[A-Za-z0-9_.-]+$/.test(config.remoteHost)) throw new Error("Bitte den Gateway-Host aus Sicht des SSH-Servers eintragen.");
  for (const key of ["sshPort", "gatewayPort", "localPort"]) if (!validPort(config[key])) throw new Error("SSH- und Gateway-Ports müssen zwischen 1 und 65535 liegen.");
  if (!password && !process.env.SSH_AUTH_SOCK) throw new Error("SSH-Passwort eingeben oder einen SSH-Agent mit entsperrtem Schlüssel bereitstellen.");
}

function describeSshError(error) {
  const message = error && error.message ? error.message : String(error);
  if (/authentication failure|all configured authentication methods failed|permission denied/i.test(message)) {
    return "SSH-Anmeldung abgelehnt. Prüfe Benutzername/Passwort oder den geladenen SSH-Agent-Schlüssel.";
  }
  if (/host denied|verification failed/i.test(message)) {
    return "SSH-Server-Hostkey wurde nicht akzeptiert. Verbindung abgebrochen.";
  }
  if (/EADDRINUSE/.test(message)) return "Der lokale Tunnel-Port ist bereits belegt. Bitte einen anderen lokalen Port wählen.";
  return "SSH-Tunnel konnte nicht starten. " + message;
}

function requestHostKeyConfirmation(webContents, hostId, host, port, fingerprint, previousFingerprint) {
  const requestId = crypto.randomUUID();
  const promise = new Promise(resolve => {
    let finished = false;
    const finish = accepted => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      pendingHostKeyConfirmations.delete(requestId);
      webContents.removeListener("destroyed", destroyed);
      resolve(Boolean(accepted));
    };
    const destroyed = () => finish(false);
    const timer = setTimeout(() => finish(false), 120000);
    pendingHostKeyConfirmations.set(requestId, {
      senderId: webContents.id,
      hostId,
      fingerprint,
      resolve: finish
    });
    if (webContents.isDestroyed()) {
      finish(false);
      return;
    }
    webContents.once("destroyed", destroyed);
    webContents.send("ssh:host-key-confirmation", {
      requestId, host, port, fingerprint, previousFingerprint: previousFingerprint || null
    });
  });
  return { requestId, promise };
}

ipcMain.handle("ssh:host-key-answer", (event, input) => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  const pending = pendingHostKeyConfirmations.get(String(input && input.requestId || ""));
  if (!pending || pending.senderId !== event.sender.id) return { ok: false, error: "Anfrage abgelaufen." };
  const accepted = input.accept === true;
  if (accepted) {
    try {
      saveKnownHost(pending.hostId, pending.fingerprint);
    } catch {
      pending.resolve(false);
      return { ok: false, error: "Der bestätigte Hostkey konnte nicht lokal gespeichert werden." };
    }
  }
  pending.resolve(accepted);
  return { ok: true };
});

function stopTunnel() {
  const server = tunnelServer;
  const client = tunnelClient;
  tunnelServer = null;
  tunnelClient = null;
  if (server && server.listening) server.close();
  if (client) client.end();
}

function startTunnel(config, password, webContents) {
  stopTunnel();
  const client = new Client();
  let connected = false;
  let setupComplete = false;
  const hostId = config.sshHost.toLowerCase() + ":" + config.sshPort;
  let pendingRequestId = "";
  const server = net.createServer(socket => {
    if (!connected) { socket.destroy(); return; }
    client.forwardOut(socket.remoteAddress || "127.0.0.1", socket.remotePort || 0,
      config.remoteHost, config.gatewayPort, (error, channel) => {
        if (error) { socket.destroy(); return; }
        socket.setNoDelay(true);
        channel.setNoDelay(true);
        socket.pipe(channel).pipe(socket);
        socket.on("error", () => channel.destroy());
        channel.on("error", () => socket.destroy());
      });
  });
  tunnelClient = client;
  tunnelServer = server;

  return new Promise((resolve, reject) => {
    let timeout;
    const fail = error => {
      if (setupComplete) return;
      setupComplete = true;
      clearTimeout(timeout);
      if (pendingRequestId) {
        const pending = pendingHostKeyConfirmations.get(pendingRequestId);
        if (pending) pending.resolve(false);
        pendingRequestId = "";
      }
      if (tunnelClient === client) {
        tunnelClient = null;
        tunnelServer = null;
      }
      if (server.listening) server.close();
      client.end();
      reject(new Error(describeSshError(error)));
    };
    const fingerprintVerifier = (hostKey, verify) => {
      const fingerprint = "SHA256:" + crypto.createHash("sha256").update(hostKey).digest("base64").replace(/=+$/, "");
      const known = readKnownHosts()[hostId];
      if (known === fingerprint) {
        verify(true);
        return;
      }
      const confirmation = requestHostKeyConfirmation(webContents, hostId, config.sshHost, config.sshPort,
        fingerprint, known);
      pendingRequestId = confirmation.requestId;
      confirmation.promise.then(accepted => {
        if (pendingRequestId === confirmation.requestId) pendingRequestId = "";
        verify(accepted);
      }).catch(() => verify(false));
    };

    client.on("error", error => {
      if (!setupComplete) fail(error);
    });
    client.once("close", () => {
      if (!setupComplete) {
        fail(new Error("SSH-Verbindung wurde vor dem Tunnelaufbau geschlossen."));
      } else if (tunnelClient === client) {
        tunnelClient = null;
        tunnelServer = null;
        if (server.listening) server.close();
      }
    });
    server.once("error", fail);
    client.once("ready", () => {
      connected = true;
      server.listen(config.localPort, "127.0.0.1");
    });
    server.once("listening", () => {
      if (setupComplete) return;
      setupComplete = true;
      clearTimeout(timeout);
      resolve();
    });
    timeout = setTimeout(() => fail(new Error("Zeitüberschreitung beim SSH-Verbindungsaufbau.")), 125000);

    try {
      client.connect({
        host: config.sshHost,
        port: config.sshPort,
        username: config.sshUser,
        password: password || undefined,
        agent: process.env.SSH_AUTH_SOCK || undefined,
        readyTimeout: 120000,
        hostVerifier: fingerprintVerifier
      });
    } catch (error) {
      fail(error);
    }
  });
}

ipcMain.on("gateway:open-direct-setup", event => {
  if (!gatewayWindow || gatewayWindow.isDestroyed() || event.sender !== gatewayWindow.webContents) return;
  openSetup("direct");
});

ipcMain.handle("connection:get", event => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  return readConfig();
});

ipcMain.handle("connection:connect", async (event, input, password) => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  const config = normalizeConfig(input || {});
  let sshPassword = typeof password === "string" ? password : "";
  validate(config, sshPassword);
  saveConfig(config);
  if (config.mode === "ssh") {
    try {
      await startTunnel(config, sshPassword, event.sender);
    } finally {
      // Password is deliberately not part of the saved connection profile.
      sshPassword = "";
    }
    openGateway("http://127.0.0.1:" + config.localPort);
  } else {
    stopTunnel();
    openGateway(config.directUrl);
  }
  return { ok: true };
});

if (process.platform === "linux") {
  // AppImages cannot install a root-owned SUID helper; retain Chromium's user-namespace sandbox.
  app.commandLine.appendSwitch("disable-setuid-sandbox");
}

app.whenReady().then(() => {
  setupMenu();
  openSetup();
  app.on("activate", () => { if (!setupWindow && !gatewayWindow) openSetup(); });
});

app.on("before-quit", stopTunnel);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

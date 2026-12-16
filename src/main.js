const { app, BrowserWindow, Menu, ipcMain, shell, dialog } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { clearGatewayUiCache } = require("./gateway-ui-cache");

const BUILD_PRODUCT = require("../package.json").clowyProduct || "gateway";
const PRODUCT = app.isPackaged ? BUILD_PRODUCT : (process.env.CLOWY_PRODUCT || BUILD_PRODUCT);
if (!["gateway", "clawclip"].includes(PRODUCT)) throw new Error("Unbekanntes Clowy-Produkt: " + PRODUCT);
const APP_NAME = PRODUCT === "clawclip" ? "Clowy ClawClip" : "Clowy Gateway";
const SERVICE_NAME = PRODUCT === "clawclip" ? "ClawClip Core" : "OpenClaw Gateway";
const APP_DATA_DIR = PRODUCT === "clawclip" ? "clowy-clawclip" : "clowy-gateway";

app.setName(APP_NAME);
app.setPath("userData", path.join(app.getPath("appData"), APP_DATA_DIR));

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    app.whenReady().then(() => {
      const window = gatewayWindow && !gatewayWindow.isDestroyed() ? gatewayWindow : setupWindow;
      if (window && !window.isDestroyed()) {
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
      } else {
        openSetup();
      }
    });
  });
}

let setupWindow = null;
let gatewayWindow = null;
let sshProcess = null;
let askpassCleanup = null;
const pendingHostKeyConfirmations = new Map();

const setupFile = path.join(__dirname, "setup.html");
const preloadFile = path.join(__dirname, "preload.js");
const appIconFile = path.join(__dirname, "..", "assets", PRODUCT === "clawclip" ? "clowy-icon.png" : "oc_chat_logo.png");
const configFile = () => path.join(app.getPath("userData"), "connection.json");
const knownHostsFile = () => path.join(app.getPath("userData"), "known-hosts.json");

const SETTINGS_VERSION = 6;

function defaultConfig() {
  return {
    target: PRODUCT, mode: "direct",
    gatewayUrl: PRODUCT === "gateway" ? "https://chatoc.sven79.de/" : "",
    coreUrl: PRODUCT === "clawclip" ? "http://127.0.0.1:4317/" : "",
    sshHost: "", sshUser: "", sshPort: 22, remoteHost: PRODUCT === "clawclip" ? "127.0.0.1" : "",
    gatewayPort: 18789, corePort: 4317, localPort: 18790
  };
}

function readConfig() {
  try {
    const stored = JSON.parse(fs.readFileSync(configFile(), "utf8"));
    if (stored.settingsVersion === SETTINGS_VERSION) return normalizeConfig(stored);
    if (stored.settingsVersion === 5) {
      const wasBundledHomeDefault = stored.target === "gateway" && stored.mode === "ssh" &&
        stored.sshHost === "192.168.1.33" && stored.sshUser === "brain" && !stored.gatewayUrl;
      const migrated = wasBundledHomeDefault ? defaultConfig() : normalizeConfig(stored);
      saveConfig(migrated);
      return migrated;
    }
    if (stored.settingsVersion === 4) {
      const defaults = defaultConfig();
      const hasExistingConnection = Boolean(stored.gatewayUrl || stored.coreUrl || stored.sshHost);
      const migrated = normalizeConfig(hasExistingConnection ? {
        ...defaults,
        ...stored,
        sshHost: stored.sshHost || defaults.sshHost,
        sshUser: stored.sshUser || defaults.sshUser,
        sshPort: stored.sshPort || defaults.sshPort,
        remoteHost: stored.remoteHost || defaults.remoteHost,
        gatewayPort: stored.gatewayPort || defaults.gatewayPort,
        corePort: stored.corePort || defaults.corePort,
        localPort: stored.localPort || defaults.localPort
      } : defaults);
      saveConfig(migrated);
      return migrated;
    }
    if (stored.settingsVersion === 3) {
      return normalizeConfig({
        ...stored,
        target: "gateway",
        gatewayUrl: stored.directUrl || defaultConfig().gatewayUrl,
        coreUrl: "",
        corePort: 4317
      });
    }
    const defaults = defaultConfig();
    saveConfig(defaults);
    return defaults;
  } catch {
    return defaultConfig();
  }
}

function normalizeConfig(config) {
  const numberOrBlank = value => value === "" || value == null ? "" : Number(value);
  return {
    target: PRODUCT,
    mode: config.mode === "ssh" ? "ssh" : "direct",
    gatewayUrl: String(config.gatewayUrl || config.directUrl || "").trim(),
    coreUrl: String(config.coreUrl || "").trim(),
    sshHost: String(config.sshHost || "").trim(),
    sshUser: String(config.sshUser || "").trim(),
    sshPort: numberOrBlank(config.sshPort),
    remoteHost: String(config.remoteHost || "").trim(),
    gatewayPort: numberOrBlank(config.gatewayPort),
    corePort: numberOrBlank(config.corePort == null ? 4317 : config.corePort),
    localPort: numberOrBlank(config.localPort)
  };
}

function saveConfig(config) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true, mode: 0o700 });
  fs.writeFileSync(configFile(), JSON.stringify({ settingsVersion: SETTINGS_VERSION, ...config }, null, 2), { mode: 0o600 });
}

function readKnownHosts() {
  try {
    const value = JSON.parse(fs.readFileSync(knownHostsFile(), "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function saveKnownHost(hostId, key) {
  const knownHosts = readKnownHosts();
  knownHosts[hostId] = {
    fingerprint: key.fingerprint,
    keyType: key.keyType,
    publicKey: key.publicKey
  };
  fs.mkdirSync(app.getPath("userData"), { recursive: true, mode: 0o700 });
  fs.writeFileSync(knownHostsFile(), JSON.stringify(knownHosts, null, 2), { mode: 0o600 });
  const lines = Object.entries(knownHosts).flatMap(([id, record]) => {
    if (!record || typeof record !== "object" || !record.keyType || !record.publicKey) return [];
    const splitAt = id.lastIndexOf(":");
    const host = id.slice(0, splitAt);
    const port = id.slice(splitAt + 1);
    const hostPattern = Number(port) === 22 ? host : `[${host}]:${port}`;
    return [`${hostPattern} ${record.keyType} ${record.publicKey}`];
  });
  fs.writeFileSync(path.join(app.getPath("userData"), "openssh-known-hosts"), lines.join("\n") + (lines.length ? "\n" : ""), { mode: 0o600 });
}

function setupMenu() {
  const template = [
    { label: APP_NAME, submenu: [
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

function openSetup() {
  if (setupWindow && !setupWindow.isDestroyed()) {
    if (setupWindow.isMinimized()) setupWindow.restore();
    setupWindow.show();
    setupWindow.focus();
    return;
  }
  setupWindow = new BrowserWindow({
    width: 760, height: 900, minWidth: 560, minHeight: 680,
    title: SERVICE_NAME + " verbinden",
    icon: appIconFile,
    backgroundColor: "#10151d",
    webPreferences: { preload: preloadFile, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  setupWindow.loadFile(setupFile);
  setupWindow.on("closed", () => { setupWindow = null; });
}

let activeTarget = PRODUCT;

async function openGateway(url, target = PRODUCT) {
  activeTarget = target;
  const title = target === "clawclip" ? "ClawClip Core" : "OpenClaw Gateway Chat";
  if (gatewayWindow && !gatewayWindow.isDestroyed()) {
    gatewayWindow.setTitle(title);
    if (target === "gateway") await clearGatewayUiCache(gatewayWindow.webContents.session, url);
    gatewayWindow.loadURL(url);
    gatewayWindow.focus();
    return;
  }
  gatewayWindow = new BrowserWindow({
    width: 1440, height: 960, minWidth: 900, minHeight: 650,
    title,
    icon: appIconFile,
    backgroundColor: "#10151d",
    webPreferences: {
      ...(target === "clawclip" ? { partition: "persist:clawclip-core" } : {}),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  });
  gatewayWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: "deny" };
  });
  gatewayWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, failedUrl, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    dialog.showErrorBox(activeTarget === "clawclip" ? "ClawClip Core konnte nicht geladen werden" : "Gateway-Seite konnte nicht geladen werden",
      errorDescription + " (Fehler " + errorCode + ")\n\n" + failedUrl +
      (activeTarget === "clawclip"
        ? "\n\nPrüfe, ob ClawClip Core, Tunnel und Anmeldung erreichbar sind."
        : "\n\nPrüfe, ob Gateway-Adresse, Tunnel und Gateway-Dienst erreichbar sind."));
  });
  if (target === "gateway") await clearGatewayUiCache(gatewayWindow.webContents.session, url);
  gatewayWindow.loadURL(url);
  gatewayWindow.on("closed", () => { gatewayWindow = null; activeTarget = PRODUCT; stopTunnel(); });
}

function validPort(port) { return Number.isInteger(port) && port > 0 && port < 65536; }

function remoteServicePort(config) {
  return config.target === "clawclip" ? config.corePort : config.gatewayPort;
}

function validate(config) {
  if (config.mode === "direct") {
    let parsed;
    const directUrl = config.target === "clawclip" ? config.coreUrl : config.gatewayUrl;
    try {
      parsed = new URL(directUrl);
    } catch {
      throw new Error(config.target === "clawclip"
        ? "Bitte eine lokale ClawClip-Core-Adresse eingeben, z. B. http://127.0.0.1:4317/."
        : "Bitte deine Gateway-URL eingeben, z. B. http://gateway.local:18789.");
    }
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Nur HTTP- oder HTTPS-Adressen werden unterstützt.");
    if (parsed.username || parsed.password || [...parsed.searchParams.keys()].some(key => /token|auth|secret|pass|key/i.test(key))) {
      throw new Error("Bitte keine Zugangsdaten oder Tokens in der URL verwenden. Die Anwendung übernimmt die Anmeldung.");
    }
    if (config.target === "clawclip" && !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)) {
      throw new Error("Direkter ClawClip-Zugriff ist nur über Loopback erlaubt. Für entfernte Cores bitte den SSH-Tunnel verwenden.");
    }
    return;
  }
  if (!config.sshHost || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(config.sshHost)) throw new Error("Bitte SSH-Servername oder IP-Adresse eintragen.");
  if (!config.sshUser || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(config.sshUser)) throw new Error("Bitte den SSH-Benutzernamen eintragen.");
  if (!config.remoteHost || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(config.remoteHost)) throw new Error("Bitte den Zielhost aus Sicht des SSH-Servers eintragen.");
  if (config.target === "clawclip" && config.remoteHost !== "127.0.0.1") {
    throw new Error("Der entfernte ClawClip Core muss auf dem SSH-Zielhost an 127.0.0.1 lauschen.");
  }
  if (!validPort(config.sshPort) || !validPort(remoteServicePort(config)) || !validPort(config.localPort)) {
    throw new Error("SSH-, Dienst- und lokale Tunnel-Ports müssen zwischen 1 und 65535 liegen.");
  }
}

function requestHostKeyConfirmation(webContents, hostId, host, port, key, previousFingerprint) {
  const fingerprint = key.fingerprint;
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
      key,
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
      saveKnownHost(pending.hostId, pending.key);
    } catch {
      pending.resolve(false);
      return { ok: false, error: "Der bestätigte Hostkey konnte nicht lokal gespeichert werden." };
    }
  }
  pending.resolve(accepted);
  return { ok: true };
});

function knownFingerprint(record) {
  if (typeof record === "string") return record;
  return record && typeof record.fingerprint === "string" ? record.fingerprint : "";
}

function fingerprintForPublicKey(publicKey) {
  const raw = Buffer.from(publicKey, "base64");
  return "SHA256:" + crypto.createHash("sha256").update(raw).digest("base64").replace(/=+$/, "");
}

function parseKeyscanOutput(output) {
  const keys = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const fields = line.trim().split(/\s+/);
    if (fields.length < 3) continue;
    const [, keyType, publicKey] = fields;
    const raw = Buffer.from(publicKey, "base64");
    if (!raw.length || raw.toString("base64") !== publicKey) continue;
    keys.push({ keyType, publicKey, fingerprint: fingerprintForPublicKey(publicKey) });
  }
  const preference = ["ssh-ed25519", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521", "ssh-rsa"];
  return keys.sort((a, b) => preference.indexOf(a.keyType) - preference.indexOf(b.keyType));
}

function runCapture(command, args, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", finish);
    child.once("close", (code, signal) => finish(null, { code, signal, stdout, stderr }));
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(new Error(command + " timed out"));
    }, timeoutMs);
  });
}

async function getTrustedHostKey(config, webContents) {
  const hostId = config.sshHost.toLowerCase() + ":" + config.sshPort;
  let scan;
  try {
    scan = await runCapture("ssh-keyscan", [
      "-T", "8", "-p", String(config.sshPort), "-t", "ed25519,ecdsa,rsa", config.sshHost
    ], 10000);
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("ssh-keyscan fehlt. Installiere auf Ubuntu/Zorin das Paket openssh-client.");
    throw error;
  }
  const keys = parseKeyscanOutput(scan.stdout);
  if (!keys.length) {
    throw new Error("Der SSH-Server lieferte keinen Hostkey. Prüfe SSH-Adresse, Port und Netzwerkverbindung.");
  }

  const known = readKnownHosts()[hostId];
  const pinned = knownFingerprint(known);
  let key = pinned ? keys.find(candidate => candidate.fingerprint === pinned) : null;
  if (!key) {
    key = keys[0];
    const confirmation = requestHostKeyConfirmation(webContents, hostId, config.sshHost, config.sshPort, key, pinned);
    if (!await confirmation.promise) throw new Error("SSH-Hostkey wurde nicht bestätigt; Tunnel abgebrochen.");
  } else {
    saveKnownHost(hostId, key);
  }
  return key;
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

async function createAskpass(password) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clowy-ssh-"));
  fs.chmodSync(directory, 0o700);
  const socketPath = path.join(directory, "askpass.sock");
  const wrapperPath = path.join(directory, "askpass");
  const server = net.createServer(socket => {
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("data", chunk => {
      buffer += chunk;
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      let prompt = "";
      try { prompt = JSON.parse(buffer.slice(0, newline)).prompt || ""; } catch {}
      const reply = password && prompt ? { password } : { password: "" };
      socket.end(JSON.stringify(reply) + "\n");
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  fs.chmodSync(socketPath, 0o600);

  const helperPath = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "src", "ssh-askpass.js")
    : path.join(__dirname, "ssh-askpass.js");
  const wrapper = "#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec " + shellQuote(process.execPath) +
    " " + shellQuote(helperPath) + " \"$@\"\n";
  fs.writeFileSync(wrapperPath, wrapper, { mode: 0o700 });
  fs.chmodSync(wrapperPath, 0o700);

  let closed = false;
  return {
    socketPath,
    wrapperPath,
    cleanup() {
      if (closed) return;
      closed = true;
      server.close();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  };
}

function stopTunnel() {
  const child = sshProcess;
  sshProcess = null;
  if (askpassCleanup) {
    askpassCleanup();
    askpassCleanup = null;
  }
  if (child && child.exitCode == null) child.kill("SIGTERM");
}

function opensshHostKeyAlgorithms(keyType) {
  if (keyType === "ssh-rsa") return "rsa-sha2-512,rsa-sha2-256,ssh-rsa";
  return keyType;
}

function explainOpenSshFailure(stderr, code) {
  if (/Permission denied/i.test(stderr)) return "SSH-Anmeldung abgelehnt. Prüfe Benutzername, Passwort, SSH-Agent und Schlüssel.";
  if (/Address already in use|Cannot assign requested address/i.test(stderr)) return "Der lokale Tunnel-Port ist bereits belegt. Bitte einen anderen lokalen Port wählen.";
  if (/Host key verification failed/i.test(stderr)) return "OpenSSH hat den Server-Hostkey abgelehnt. Hostkey prüfen und erneut bestätigen.";
  if (/Could not resolve hostname|Name or service not known/i.test(stderr)) return "Der SSH-Servername konnte nicht aufgelöst werden.";
  const details = stderr.trim().split(/\r?\n/).slice(-5).join("\n");
  return "OpenSSH-Tunnel konnte nicht starten (Exit " + code + ")." + (details ? "\n" + details : "");
}

async function startTunnel(config, password, webContents) {
  stopTunnel();
  const key = await getTrustedHostKey(config, webContents);
  let askpass = null;
  if (password) askpass = await createAskpass(password);
  const knownHostsPath = path.join(app.getPath("userData"), "openssh-known-hosts");
  const args = [
    "-N", "-T", "-v", "-S", "none",
    "-o", "ExitOnForwardFailure=yes",
    "-o", "ConnectTimeout=15",
    "-o", "NumberOfPasswordPrompts=1",
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3",
    "-o", "StrictHostKeyChecking=yes",
    "-o", "UserKnownHostsFile=" + knownHostsPath,
    "-o", "GlobalKnownHostsFile=/dev/null",
    "-o", "HostKeyAlgorithms=" + opensshHostKeyAlgorithms(key.keyType),
    "-o", "BatchMode=" + (password ? "no" : "yes"),
    "-L", "127.0.0.1:" + config.localPort + ":" + config.remoteHost + ":" + remoteServicePort(config),
    "-p", String(config.sshPort),
    "-l", config.sshUser,
    "--", config.sshHost
  ];
  const env = { ...process.env };
  if (askpass) {
    env.SSH_ASKPASS = askpass.wrapperPath;
    env.SSH_ASKPASS_REQUIRE = "force";
    env.OPENCLAW_ASKPASS_SOCKET = askpass.socketPath;
    if (!env.DISPLAY) env.DISPLAY = ":0";
  } else {
    env.SSH_ASKPASS_REQUIRE = "never";
  }

  return new Promise((resolve, reject) => {
    let ready = false;
    let finished = false;
    let stderr = "";
    const child = spawn("ssh", args, { stdio: ["ignore", "ignore", "pipe"], env });
    sshProcess = child;
    if (askpass) askpassCleanup = askpass.cleanup;

    const cleanupAskpass = () => {
      if (askpassCleanup) {
        askpassCleanup();
        askpassCleanup = null;
      } else if (askpass) {
        askpass.cleanup();
      }
    };
    const fail = error => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (sshProcess === child) sshProcess = null;
      cleanupAskpass();
      if (child.exitCode == null) child.kill("SIGTERM");
      reject(error);
    };
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", chunk => {
      stderr = (stderr + chunk).slice(-12000);
      const listening = new RegExp("Local forwarding listening on 127\\.0\\.0\\.1 port " + config.localPort + "\\.");
      if (!ready && listening.test(stderr)) {
        ready = true;
        finished = true;
        clearTimeout(timeout);
        cleanupAskpass();
        resolve();
      }
    });
    child.once("error", error => fail(new Error(error.code === "ENOENT"
      ? "OpenSSH fehlt. Installiere auf Ubuntu/Zorin das Paket openssh-client."
      : "OpenSSH konnte nicht gestartet werden: " + error.message)));
    child.once("exit", (code, signal) => {
      if (!ready) {
        fail(new Error(explainOpenSshFailure(stderr, code == null ? signal : code)));
        return;
      }
      if (sshProcess !== child) return;
      sshProcess = null;
      cleanupAskpass();
      if (gatewayWindow && !gatewayWindow.isDestroyed()) {
        const name = activeTarget === "clawclip" ? "ClawClip-Core-Tunnel" : "Gateway-Tunnel";
        dialog.showErrorBox(name + " unterbrochen", "Die SSH-Verbindung wurde beendet.\n\n" + explainOpenSshFailure(stderr, code == null ? signal : code));
      }
    });
    const timeout = setTimeout(() => {
      fail(new Error("Zeitüberschreitung beim SSH-Tunnelstart. " + (stderr.trim().split(/\r?\n/).slice(-4).join("\n"))));
    }, 25000);
  });
}

ipcMain.handle("app:product", event => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  return {
    id: PRODUCT,
    appName: APP_NAME,
    serviceName: SERVICE_NAME,
    icon: PRODUCT === "clawclip" ? "../assets/clowy-icon.png" : "../assets/oc_chat_logo.png"
  };
});

ipcMain.handle("connection:get", event => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  return readConfig();
});

async function waitForClawClipCore(baseUrl) {
  const healthUrl = new URL("/healthz", baseUrl);
  let lastStatus = "";
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const response = await fetch(healthUrl, { redirect: "error", signal: AbortSignal.timeout(2000) });
      const body = await response.json().catch(() => null);
      if (response.ok && body && body.status === "ok") return;
      lastStatus = "HTTP " + response.status;
    } catch (error) {
      lastStatus = error && error.name === "TimeoutError" ? "Zeitüberschreitung" : "keine Core-Antwort";
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("ClawClip Core ist über die Verbindung nicht gesund erreichbar (" + lastStatus + "). Prüfe Dienst, Port und Tunnel.");
}

async function getClawClipUiUrl(baseUrl) {
  const uiUrl = new URL("/review", baseUrl);
  try {
    const response = await fetch(uiUrl, { redirect: "error", signal: AbortSignal.timeout(4000) });
    const contentType = response.headers.get("content-type") || "";
    if (response.ok && contentType.includes("text/html")) return uiUrl.toString();
    if (response.status === 404) {
      const reviewerApiUrl = new URL("/api/v1/human/task-proposals?projectId=clowy-readiness-probe&limit=1", baseUrl);
      let reviewerApiStatus = 0;
      try {
        const apiResponse = await fetch(reviewerApiUrl, { redirect: "error", signal: AbortSignal.timeout(3000) });
        reviewerApiStatus = apiResponse.status;
      } catch {}
      if (reviewerApiStatus === 404) {
        throw new Error("Der ClawClip Core ist erreichbar, stellt aber nur die Agent-API bereit. Die Reviewer-Oberfläche (/review) und Human-API (/api/v1/human/task-proposals) fehlen auf dem Server. Ein AppImage-Update allein kann diese Core-Routen nicht hinzufügen; der Core-Server muss aktualisiert werden.");
      }
      throw new Error("Der ClawClip Core besitzt Reviewer-API-Routen, aber keine Weboberfläche unter /review. Bitte die passende Core-Version bereitstellen.");
    }
    throw new Error("Die ClawClip-Core-Oberfläche ist nicht verfügbar (HTTP " + response.status + ").");
  } catch (error) {
    if (error && error.message && error.message.includes("Der ClawClip Core ist erreichbar")) throw error;
    if (error && error.message && error.message.includes("Der ClawClip Core besitzt")) throw error;
    throw new Error("ClawClip-Core-Oberfläche unter /review nicht erreichbar. Prüfe Core, Tunnel und Verbindung.");
  }
}

ipcMain.handle("connection:connect", async (event, input, password) => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  const config = normalizeConfig({ ...(input || {}), target: PRODUCT });
  let sshPassword = typeof password === "string" ? password : "";
  validate(config);
  if (gatewayWindow && !gatewayWindow.isDestroyed() && activeTarget !== config.target) {
    const previousWindow = gatewayWindow;
    gatewayWindow = null;
    previousWindow.removeAllListeners("closed");
    previousWindow.destroy();
    stopTunnel();
  }
  saveConfig(config);
  const targetUrl = config.target === "clawclip" ? config.coreUrl : config.gatewayUrl;
  if (config.mode === "ssh") {
    try {
      await startTunnel(config, sshPassword, event.sender);
    } finally {
      // Password is deliberately not part of the saved connection profile.
      sshPassword = "";
    }
    const forwardedUrl = "http://127.0.0.1:" + config.localPort + "/";
    if (config.target === "clawclip") {
      try {
        await waitForClawClipCore(forwardedUrl);
        openGateway(await getClawClipUiUrl(forwardedUrl), config.target);
      } catch (error) {
        stopTunnel();
        throw error;
      }
    } else {
      await openGateway(forwardedUrl, config.target);
    }
  } else {
    stopTunnel();
    if (config.target === "clawclip") {
      await waitForClawClipCore(targetUrl);
      openGateway(await getClawClipUiUrl(targetUrl), config.target);
    } else {
      await openGateway(targetUrl, config.target);
    }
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

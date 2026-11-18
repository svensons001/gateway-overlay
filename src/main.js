const { app, BrowserWindow, Menu, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");

let setupWindow = null;
let gatewayWindow = null;
let tunnel = null;
let tunnelOutput = "";

const setupFile = path.join(__dirname, "setup.html");
const preloadFile = path.join(__dirname, "preload.js");
const configFile = () => path.join(app.getPath("userData"), "connection.json");

function defaultConfig() {
  return { mode: "direct", directUrl: "", sshTarget: "", sshPort: "", remoteHost: "", gatewayPort: "", localPort: "" };
}

function readConfig() {
  try {
    const stored = JSON.parse(fs.readFileSync(configFile(), "utf8"));
    if (stored.settingsVersion !== 1) {
      // Clear connection details saved by the personal prototype before this neutral release.
      const defaults = defaultConfig();
      fs.writeFileSync(configFile(), JSON.stringify({ settingsVersion: 1, ...defaults }, null, 2), { mode: 0o600 });
      return defaults;
    }
    return normalizeConfig(stored);
  } catch {
    return defaultConfig();
  }
}

function normalizeConfig(config) {
  return {
    mode: config.mode === "ssh" ? "ssh" : "direct",
    directUrl: String(config.directUrl || "").trim(),
    sshTarget: String(config.sshTarget || "").trim(),
    sshPort: config.sshPort === "" || config.sshPort == null ? "" : Number(config.sshPort),
    remoteHost: String(config.remoteHost || "").trim(),
    gatewayPort: config.gatewayPort === "" || config.gatewayPort == null ? "" : Number(config.gatewayPort),
    localPort: config.localPort === "" || config.localPort == null ? "" : Number(config.localPort)
  };
}

function saveConfig(config) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true, mode: 0o700 });
  fs.writeFileSync(configFile(), JSON.stringify({ settingsVersion: 1, ...config }, null, 2), { mode: 0o600 });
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

function openSetup() {
  if (setupWindow && !setupWindow.isDestroyed()) { setupWindow.focus(); return; }
  setupWindow = new BrowserWindow({
    width: 720, height: 780, minWidth: 560, minHeight: 620,
    title: "Clowy Gateway verbinden",
    backgroundColor: "#10151d",
    webPreferences: { preload: preloadFile, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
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
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  gatewayWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: "deny" };
  });
  gatewayWindow.loadURL(url);
  gatewayWindow.on("closed", () => { gatewayWindow = null; stopTunnel(); });
}

function validPort(port) { return Number.isInteger(port) && port > 0 && port < 65536; }

function validate(config) {
  if (config.mode === "direct") {
    let parsed;
    try { parsed = new URL(config.directUrl); } catch { throw new Error("Bitte deine Gateway-URL eingeben, z. B. http://gateway.local:18789."); }
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Nur HTTP- oder HTTPS-Gateway-Adressen werden unterstützt.");
    if (parsed.username || parsed.password || [...parsed.searchParams.keys()].some(key => /token|auth|secret|pass|key/i.test(key))) {
      throw new Error("Bitte keine Zugangsdaten oder Tokens in der URL verwenden. Die Control UI übernimmt die Anmeldung.");
    }
    return;
  }
  if (!config.sshTarget || config.sshTarget.startsWith("-") || !/^[A-Za-z0-9_.@-]+$/.test(config.sshTarget)) throw new Error("SSH-Ziel fehlt oder enthält nicht unterstützte Zeichen. Trage z. B. user@server oder einen SSH-Alias ein.");
  if (!config.remoteHost || !/^[A-Za-z0-9_.-]+$/.test(config.remoteHost)) throw new Error("Bitte den Gateway-Host aus Sicht des SSH-Servers eintragen, z. B. 127.0.0.1.");
  for (const key of ["sshPort", "gatewayPort", "localPort"]) if (!validPort(config[key])) throw new Error("SSH- und Gateway-Ports müssen zwischen 1 und 65535 liegen.");
}

function canConnect(port) {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.setTimeout(250);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
  });
}

function stopTunnel() {
  if (tunnel && !tunnel.killed) tunnel.kill("SIGTERM");
  tunnel = null;
}

async function startTunnel(config) {
  stopTunnel();
  tunnelOutput = "";
  const args = [
    "-N", "-T",
    "-o", "BatchMode=yes",
    "-o", "ExitOnForwardFailure=yes",
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3",
    "-p", String(config.sshPort),
    "-L", `127.0.0.1:${config.localPort}:${config.remoteHost}:${config.gatewayPort}`,
    config.sshTarget
  ];
  tunnel = spawn("ssh", args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  tunnel.stderr.on("data", chunk => { tunnelOutput = (tunnelOutput + chunk.toString()).slice(-4000); });
  const child = tunnel;
  let exit;
  child.once("error", error => { tunnelOutput += `\n${error.message}`; exit = { code: null, signal: null }; });
  child.once("exit", (code, signal) => { exit = { code, signal }; });
  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    if (exit) throw new Error(`SSH-Tunnel konnte nicht starten. ${tunnelOutput.trim() || `ssh beendet (Code ${exit.code}).`}`);
    if (await canConnect(config.localPort)) return;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  stopTunnel();
  throw new Error(`Kein Gateway über den Tunnel auf 127.0.0.1:${config.localPort} erreichbar. Prüfe SSH-Ziel, Schlüssel/ssh-agent und ob das Gateway auf dem entfernten Host lauscht. ${tunnelOutput.trim()}`);
}

ipcMain.handle("connection:get", event => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  return readConfig();
});

ipcMain.handle("connection:connect", async (event, input) => {
  if (!event.senderFrame.url.startsWith("file://")) throw new Error("Not allowed");
  const config = normalizeConfig(input || {});
  validate(config);
  saveConfig(config);
  if (config.mode === "ssh") {
    await startTunnel(config);
    openGateway(`http://127.0.0.1:${config.localPort}`);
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

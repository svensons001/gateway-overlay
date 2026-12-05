const form = document.querySelector("#connection");
const status = document.querySelector("#status");
const connectButton = document.querySelector(".connect");
const modeTabs = [...document.querySelectorAll(".tab")];
const sshPassword = document.querySelector("#sshPassword");
const hostKeyPanel = document.querySelector("#hostkey-confirmation");
const hostKeyFingerprint = document.querySelector("#hostkey-fingerprint");
const hostKeyNotice = document.querySelector("#hostkey-notice");
const hostKeyAccepted = document.querySelector("#accept-hostkey");
const hostKeyAcceptButton = document.querySelector("#hostkey-accept");
const hostKeyRejectButton = document.querySelector("#hostkey-reject");
const remoteHost = document.querySelector("#remoteHost");
const remotePort = document.querySelector("#remotePort");
let mode = "direct";
let target = "gateway";
let gatewayRemoteHost = "";
let gatewayPort = "";
let corePort = 4317;
let pendingHostKeyRequestId = "";

function syncPanelControlState(panel, active) {
  panel.querySelectorAll("input, select, textarea").forEach(control => {
    const section = control.closest("section");
    control.disabled = !active || Boolean(section && section.hidden);
  });
}

function setMode(value) {
  mode = value;
  modeTabs.forEach(tab => {
    const selected = tab.dataset.mode === value;
    tab.classList.toggle("selected", selected);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  document.querySelector("#direct-panel").hidden = value !== "direct";
  document.querySelector("#direct-gateway").hidden = value !== "direct" || target !== "gateway";
  document.querySelector("#direct-clawclip").hidden = value !== "direct" || target !== "clawclip";
  document.querySelector("#ssh-fields").hidden = value !== "ssh";
  syncPanelControlState(document.querySelector("#direct-panel"), value === "direct");
  syncPanelControlState(document.querySelector("#ssh-fields"), value === "ssh");
  if (value !== "ssh") {
    sshPassword.value = "";
    if (pendingHostKeyRequestId) {
      window.clowyDesktop.answerHostKey(pendingHostKeyRequestId, false);
      pendingHostKeyRequestId = "";
    }
    hostKeyPanel.hidden = true;
  }
}

function captureTargetFields() {
  if (target === "gateway") {
    gatewayRemoteHost = remoteHost.value;
    gatewayPort = remotePort.value;
  } else {
    corePort = remotePort.value === "" ? 4317 : Number(remotePort.value);
  }
}

function setProduct(product) {
  target = product.id;
  document.title = product.appName + " verbinden";
  document.querySelector("#brand-mark").src = product.icon;
  document.querySelector("#eyebrow").textContent = product.id === "clawclip" ? "CLOWY · CLAWCLIP CORE" : "CLOWY · OPENCLAW GATEWAY";
  document.querySelector("#page-title").textContent = product.serviceName + " verbinden";
  document.querySelector("#intro-copy").textContent = target === "clawclip"
    ? "Öffne die ClawClip-Core-Oberfläche. Ein entfernter Core wird sicher über einen eigenen SSH-Tunnel erreicht."
    : "Öffne die OpenClaw Control UI als Desktop-Fenster. Ein entfernter Gateway kann über einen eigenen SSH-Tunnel erreicht werden.";
  document.querySelector("#direct-gateway").hidden = target !== "gateway";
  document.querySelector("#direct-clawclip").hidden = target !== "clawclip";
  if (target === "clawclip") {
    remoteHost.value = "127.0.0.1";
    remoteHost.readOnly = true;
    remoteHost.setAttribute("aria-readonly", "true");
    document.querySelector("#remoteHostLabel").textContent = "Core-Listener am SSH-Server";
    document.querySelector("#remotePortLabel").textContent = "ClawClip-Core-Port am Server";
    remotePort.placeholder = "4317";
  } else {
    remoteHost.readOnly = false;
    remoteHost.removeAttribute("aria-readonly");
    document.querySelector("#remoteHostLabel").textContent = "Gateway-Ziel am Server";
    document.querySelector("#remotePortLabel").textContent = "Gateway-Port am Server";
    remotePort.placeholder = "18789";
  }
  setMode(mode);
}

modeTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => setMode(tab.dataset.mode));
  tab.addEventListener("keydown", event => {
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % modeTabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + modeTabs.length) % modeTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = modeTabs.length - 1;
    else return;
    event.preventDefault();
    modeTabs[nextIndex].focus();
    setMode(modeTabs[nextIndex].dataset.mode);
  });
});

function assign(id, value) {
  const el = document.getElementById(id);
  if (value !== undefined && value !== null) el.value = value;
}

Promise.all([window.clowyDesktop.getProduct(), window.clowyDesktop.getConfig()]).then(([product, config]) => {
  setProduct(product);
  gatewayRemoteHost = config.remoteHost || "";
  gatewayPort = config.gatewayPort || "";
  corePort = config.corePort || 4317;
  assign("gatewayUrl", config.gatewayUrl || "");
  assign("coreUrl", config.coreUrl || "");
  assign("sshHost", config.sshHost || "");
  assign("sshUser", config.sshUser || "");
  assign("sshPort", config.sshPort || "");
  assign("localPort", config.localPort || "");
  if (target === "clawclip") {
    remoteHost.value = "127.0.0.1";
    remotePort.value = corePort;
  } else {
    remoteHost.value = gatewayRemoteHost;
    remotePort.value = gatewayPort;
  }
  setMode(config.mode || "direct");
  form.hidden = false;
}).catch(error => {
  status.className = "status error";
  status.textContent = error?.message || "Produktkonfiguration konnte nicht geladen werden.";
});

window.clowyDesktop.onHostKeyConfirmation(details => {
  if (mode !== "ssh") {
    void window.clowyDesktop.answerHostKey(details.requestId, false).catch(() => {});
    return;
  }
  pendingHostKeyRequestId = details.requestId;
  hostKeyFingerprint.textContent = details.fingerprint;
  const endpoint = details.effectiveHost + ":" + details.effectivePort;
  const enteredTarget = details.host + ":" + details.port;
  const routeDescription = endpoint === enteredTarget
    ? endpoint
    : "SSH-Ziel " + enteredTarget + " → Endpunkt " + endpoint;
  const identityDescription = details.hostKeyAlias
    ? " HostKeyAlias: " + details.hostKeyAlias + "; Hostkey-Identität: " + details.hostKeyIdentity + "."
    : " Hostkey-Identität: " + details.hostKeyIdentity + ".";
  hostKeyNotice.textContent = details.previousFingerprint
    ? "Der Hostkey für " + routeDescription + identityDescription + " unterscheidet sich vom zuvor gespeicherten Wert. Nur bei erwarteter Schlüsselrotation nach unabhängiger Prüfung fortfahren. Bisher: " + details.previousFingerprint
    : "Neuer Server-Hostkey für " + routeDescription + "." + identityDescription + " Vergleiche den Fingerprint mit einer vertrauenswürdigen Quelle.";
  hostKeyAccepted.checked = false;
  hostKeyRejectButton.disabled = false;
  hostKeyAcceptButton.disabled = true;
  hostKeyPanel.hidden = false;
  status.className = "status warning";
  status.textContent = "Bitte den angezeigten Server-Hostkey prüfen und ausdrücklich bestätigen oder ablehnen.";
  hostKeyPanel.scrollIntoView({ behavior: "smooth", block: "center" });
});

hostKeyAccepted.addEventListener("change", () => {
  hostKeyAcceptButton.disabled = !hostKeyAccepted.checked;
});

hostKeyAcceptButton.addEventListener("click", async () => {
  if (!pendingHostKeyRequestId || !hostKeyAccepted.checked) return;
  const requestId = pendingHostKeyRequestId;
  hostKeyAcceptButton.disabled = true;
  hostKeyRejectButton.disabled = true;
  try {
    const result = await window.clowyDesktop.answerHostKey(requestId, true);
    if (!result.ok) throw new Error(result.error || "Hostkey konnte nicht gespeichert werden.");
    pendingHostKeyRequestId = "";
    hostKeyPanel.hidden = true;
    status.className = "status";
    status.textContent = "Hostkey bestätigt. SSH-Anmeldung läuft …";
  } catch (error) {
    status.className = "status error";
    status.textContent = error?.message || "Hostkey-Bestätigung fehlgeschlagen.";
    hostKeyRejectButton.disabled = false;
  }
});

hostKeyRejectButton.addEventListener("click", async () => {
  if (!pendingHostKeyRequestId) return;
  const requestId = pendingHostKeyRequestId;
  pendingHostKeyRequestId = "";
  hostKeyPanel.hidden = true;
  hostKeyAccepted.checked = false;
  await window.clowyDesktop.answerHostKey(requestId, false);
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  captureTargetFields();
  hostKeyPanel.hidden = true;
  status.className = "status";
  const serviceName = target === "clawclip" ? "ClawClip Core" : "Gateway";
  status.textContent = mode === "ssh" ? "SSH-Tunnel für " + serviceName + " wird geöffnet …" : serviceName + " wird geöffnet …";
  connectButton.disabled = true;
  const numericField = id => {
    const value = document.querySelector("#" + id).value;
    return value === "" ? "" : Number(value);
  };
  const config = {
    target,
    mode,
    gatewayUrl: document.querySelector("#gatewayUrl").value,
    coreUrl: document.querySelector("#coreUrl").value,
    sshHost: document.querySelector("#sshHost").value,
    sshUser: document.querySelector("#sshUser").value,
    sshPort: numericField("sshPort"),
    remoteHost: target === "clawclip" ? "127.0.0.1" : gatewayRemoteHost,
    gatewayPort: gatewayPort === "" ? "" : Number(gatewayPort),
    corePort: corePort === "" ? 4317 : Number(corePort),
    localPort: numericField("localPort")
  };
  let password = mode === "ssh" ? sshPassword.value : "";
  sshPassword.value = "";
  try {
    await window.clowyDesktop.connect(config, password);
    status.className = "status success";
    status.textContent = target === "clawclip"
      ? "ClawClip Core ist erreichbar. Die Oberfläche öffnet sich in einem eigenen Fenster."
      : "Verbunden. Die Gateway-Oberfläche öffnet sich in einem eigenen Fenster.";
  } catch (error) {
    status.className = "status error";
    status.textContent = error?.message || "Verbindung fehlgeschlagen.";
  } finally {
    password = "";
    connectButton.disabled = false;
  }
});

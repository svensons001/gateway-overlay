const form = document.querySelector("#connection");
const status = document.querySelector("#status");
const tabs = [...document.querySelectorAll(".tab")];
let mode = "direct";

function setMode(value) {
  mode = value;
  tabs.forEach(tab => tab.classList.toggle("selected", tab.dataset.mode === value));
  document.querySelector("#direct-fields").hidden = value !== "direct";
  document.querySelector("#ssh-fields").hidden = value !== "ssh";
}

tabs.forEach(tab => tab.addEventListener("click", () => setMode(tab.dataset.mode)));

function assign(id, value) {
  const el = document.getElementById(id);
  if (value !== undefined && value !== null) el.value = value;
}

window.clowyDesktop.getConfig().then(config => {
  setMode(config.mode || "direct");
  assign("directUrl", config.directUrl || "");
  assign("sshTarget", config.sshTarget);
  assign("sshPort", config.sshPort || "");
  assign("remoteHost", config.remoteHost || "");
  assign("gatewayPort", config.gatewayPort || "");
  assign("localPort", config.localPort || "");
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  status.className = "status";
  status.textContent = mode === "ssh" ? "SSH-Tunnel wird geöffnet …" : "Gateway wird geöffnet …";
  const config = {
    mode,
    directUrl: document.querySelector("#directUrl").value,
    sshTarget: document.querySelector("#sshTarget").value,
    sshPort: Number(document.querySelector("#sshPort").value),
    remoteHost: document.querySelector("#remoteHost").value,
    gatewayPort: Number(document.querySelector("#gatewayPort").value),
    localPort: Number(document.querySelector("#localPort").value)
  };
  try {
    await window.clowyDesktop.connect(config);
    status.className = "status success";
    status.textContent = "Verbunden. Die Gateway-Oberfläche öffnet sich in einem eigenen Fenster.";
  } catch (error) {
    status.className = "status error";
    status.textContent = error?.message || "Verbindung fehlgeschlagen.";
  }
});

const { ipcRenderer } = require("electron");

window.addEventListener("DOMContentLoaded", () => {
  if (!document.body || document.getElementById("clowy-direct-connection-button")) return;

  const button = document.createElement("button");
  button.id = "clowy-direct-connection-button";
  button.type = "button";
  button.textContent = "Zur Direktverbindung";
  button.setAttribute("aria-label", "Zum Verbindungsdialog wechseln und Direktverbindung auswählen");
  button.title = "Direkte Gateway-Verbindung einrichten";
  button.addEventListener("click", () => ipcRenderer.send("gateway:open-direct-setup"));

  document.body.prepend(button);
}, { once: true });

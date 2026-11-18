const { ipcRenderer } = require("electron");

window.addEventListener("DOMContentLoaded", () => {
  if (!document.body || document.getElementById("clowy-mainchat-button")) return;

  const button = document.createElement("button");
  button.id = "clowy-mainchat-button";
  button.type = "button";
  button.textContent = "Zum Hauptchat";
  button.setAttribute("aria-label", "OpenClaw Hauptchat öffnen");
  button.title = "OpenClaw Hauptchat öffnen";
  button.addEventListener("click", () => ipcRenderer.send("gateway:open-main-chat"));

  document.body.prepend(button);
}, { once: true });

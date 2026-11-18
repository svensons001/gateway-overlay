const { ipcRenderer } = require("electron");

window.addEventListener("DOMContentLoaded", () => {
  if (!document.body || document.getElementById("clowy-chat-frontend-button")) return;

  const button = document.createElement("button");
  button.id = "clowy-chat-frontend-button";
  button.type = "button";
  button.textContent = "Zum Chat-Frontend";
  button.setAttribute("aria-label", "Zum Chat-Frontend wechseln");
  button.title = "OpenClaw Chat-Frontend öffnen";
  button.addEventListener("click", () => ipcRenderer.send("gateway:open-chat-frontend"));

  document.body.prepend(button);
}, { once: true });

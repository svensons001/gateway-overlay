const { ipcRenderer } = require("electron");

window.addEventListener("DOMContentLoaded", () => {
  if (!document.body || document.getElementById("clowy-chat-frontend-button")) return;

  const host = document.createElement("div");
  host.id = "clowy-chat-frontend-button-host";
  host.style.cssText = [
    "position:fixed",
    "right:20px",
    "bottom:20px",
    "z-index:2147483647"
  ].join(";");

  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    button {
      appearance: none;
      border: 1px solid rgba(255,255,255,.18);
      border-radius: 999px;
      padding: 12px 18px;
      color: #fff;
      background: #6d5dfc;
      box-shadow: 0 8px 28px rgba(0,0,0,.32);
      font: 600 14px/1.2 system-ui, sans-serif;
      cursor: pointer;
    }
    button:hover { background: #5948ea; }
    button:focus-visible { outline: 3px solid #b9b2ff; outline-offset: 3px; }
  `;

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Zum Chat-Frontend";
  button.setAttribute("aria-label", "Zum Chat-Frontend wechseln");
  button.title = "OpenClaw Chat-Frontend öffnen";
  button.addEventListener("click", () => ipcRenderer.send("gateway:open-chat-frontend"));

  shadow.append(style, button);
  document.body.append(host);
}, { once: true });

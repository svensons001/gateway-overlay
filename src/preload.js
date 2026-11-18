const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("clowyDesktop", {
  getConfig: () => ipcRenderer.invoke("connection:get"),
  connect: (config, password) => ipcRenderer.invoke("connection:connect", config, password),
  onHostKeyConfirmation: callback => {
    const listener = (_event, details) => callback(details);
    ipcRenderer.on("ssh:host-key-confirmation", listener);
    return () => ipcRenderer.removeListener("ssh:host-key-confirmation", listener);
  },
  answerHostKey: (requestId, accept) => ipcRenderer.invoke("ssh:host-key-answer", { requestId, accept }),
  onSelectMode: callback => {
    const listener = (_event, mode) => callback(mode);
    ipcRenderer.on("connection:select-mode", listener);
    return () => ipcRenderer.removeListener("connection:select-mode", listener);
  }
});

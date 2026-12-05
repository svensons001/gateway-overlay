const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("clowyDesktop", {
  getProduct: () => ipcRenderer.invoke("app:product"),
  getConfig: () => ipcRenderer.invoke("connection:get"),
  connect: (config, password) => ipcRenderer.invoke("connection:connect", config, password),
  onHostKeyConfirmation: callback => {
    const listener = (_event, details) => callback(details);
    ipcRenderer.on("ssh:host-key-confirmation", listener);
    return () => ipcRenderer.removeListener("ssh:host-key-confirmation", listener);
  },
  answerHostKey: (requestId, accept) => ipcRenderer.invoke("ssh:host-key-answer", { requestId, accept })
});

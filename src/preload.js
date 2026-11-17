const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("clowyDesktop", {
  getConfig: () => ipcRenderer.invoke("connection:get"),
  connect: config => ipcRenderer.invoke("connection:connect", config)
});

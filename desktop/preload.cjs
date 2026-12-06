// Pont minimal entre la page du jeu et l'appli : infos d'hébergement, tunnel, quitter.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("cddDesktop", {
  hostInfo: () => ipcRenderer.invoke("host-info"),
  startTunnel: () => ipcRenderer.invoke("start-tunnel"),
  onHostInfo: (f) => ipcRenderer.on("host-info-changed", () => f()),
  quit: () => ipcRenderer.send("quit"),
  toggleFullscreen: () => ipcRenderer.send("fullscreen"),
});

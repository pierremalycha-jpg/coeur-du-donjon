// ─────────────────────────────────────────────────────────────
//  Appli Windows de Cœur du Donjon (Electron).
//  Au lancement : démarre le serveur du jeu sur ce PC, puis ouvre
//  la fenêtre du jeu. « Héberger » ouvre en plus un passage Internet
//  gratuit (tunnel Cloudflare, sans compte) pour les amis à distance ;
//  ceux du même réseau passent par l'adresse locale du PC.
// ─────────────────────────────────────────────────────────────
import { app, BrowserWindow, ipcMain, shell, dialog } from "electron";
import { spawn } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let port = 2567;
const tunnel = { proc: null, url: null, state: "off", error: "" };

/** Premier port libre à partir de `from` (si une autre appli occupe 2567). */
function freePort(from) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(freePort(from + 1)));
    s.once("listening", () => s.close(() => resolve(from)));
    s.listen(from);
  });
}

/** Adresses du PC sur le réseau local (box, Wi-Fi), les plus probables d'abord. */
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback|Tailscale|ZeroTier|docker/i.test(name)) continue;
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) out.push(a.address);
  }
  const score = (ip) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : 2);
  return out.sort((a, b) => score(a) - score(b));
}

function cloudflaredPath() {
  const exe = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
  const cands = [path.join(process.resourcesPath ?? "", exe), path.join(here, "resources", exe)];
  return cands.find((p) => fs.existsSync(p)) ?? exe;   // sinon : celui du PATH
}

function notify() { win?.webContents.send("host-info-changed"); }

function startTunnel() {
  if (tunnel.proc || tunnel.state === "on") return;
  tunnel.state = "starting"; tunnel.error = ""; notify();
  let proc;
  try {
    proc = spawn(cloudflaredPath(), ["tunnel", "--no-autoupdate", "--url", `http://localhost:${port}`], { windowsHide: true });
  } catch (e) { tunnel.state = "error"; tunnel.error = "outil réseau introuvable"; notify(); return; }
  tunnel.proc = proc;
  const timer = setTimeout(() => { if (tunnel.state === "starting") { tunnel.state = "error"; tunnel.error = "délai dépassé"; notify(); } }, 45000);
  const onData = (buf) => {
    const m = String(buf).match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !tunnel.url) {
      // laisse le temps à l'adresse d'être connue sur Internet avant de la donner
      setTimeout(() => { tunnel.url = m[0]; tunnel.state = "on"; clearTimeout(timer); notify(); }, 2500);
    }
  };
  proc.stdout.on("data", onData); proc.stderr.on("data", onData);
  proc.on("error", () => { tunnel.state = "error"; tunnel.error = "outil réseau introuvable"; tunnel.proc = null; notify(); });
  proc.on("exit", () => {
    tunnel.proc = null; tunnel.url = null;
    if (tunnel.state !== "error") { tunnel.state = "error"; tunnel.error = "passage fermé"; }
    clearTimeout(timer); notify();
  });
}
function stopTunnel() { try { tunnel.proc?.kill(); } catch { /* déjà fermé */ } tunnel.proc = null; }

ipcMain.handle("host-info", () => ({ port, lan: lanAddresses(), tunnel: tunnel.url, tunnelState: tunnel.state, tunnelError: tunnel.error }));
ipcMain.handle("start-tunnel", () => { if (tunnel.state === "error") tunnel.state = "off"; startTunnel(); });
ipcMain.on("quit", () => app.quit());
ipcMain.on("fullscreen", () => win?.setFullScreen(!win.isFullScreen()));

async function boot() {
  port = await freePort(2567);
  const appDir = path.join(here, "app");
  try {
    const { startServer } = await import(pathToFileURL(path.join(appDir, "server.mjs")).href);
    await startServer(port, path.join(appDir, "client"));
  } catch (e) {
    dialog.showErrorBox("Cœur du Donjon", `Le serveur du jeu n'a pas pu démarrer :\n${e?.stack ?? e}`);
    app.quit(); return;
  }
  const local = `http://localhost:${port}/`;
  win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1024, minHeight: 640, show: false,
    backgroundColor: "#07060a", autoHideMenuBar: true, title: "Cœur du Donjon",
    icon: path.join(here, "build", "icon.png"),
    webPreferences: { preload: path.join(here, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  win.setMenu(null);
  win.once("ready-to-show", () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: "deny" }; });
  // Hôte injoignable (mauvais lien, PC de l'hôte éteint) : retour au menu avec un message
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (isMain && !url.startsWith(local) && code !== -3) void win.loadURL(`${local}?joinerr=1`);
  });
  win.on("page-title-updated", (e) => e.preventDefault());
  await win.loadURL(local);
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(boot);
app.on("window-all-closed", () => app.quit());
app.on("before-quit", stopTunnel);

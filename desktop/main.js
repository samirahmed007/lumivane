/**
 * Lumivane Desktop — Electron shell with system-tray support.
 *
 *  • Starts the Lumivane server (the bundled Next.js standalone build) in the background.
 *  • Closing the window hides it to the system tray — the server keeps running.
 *  • Tray menu: Open Lumivane · Open in browser · Start with system · Quit (stops the server completely).
 *
 * Usage (from the project root, after `npm run build`):
 *   cd desktop && npm install && npm start
 * Usage (packaged app): the app folder next to this file holds the standalone server.
 * Environment:
 *   LUMIVANE_URL   use an already running server instead of spawning one (e.g. http://localhost:3000)
 *   LUMIVANE_PORT  port for the spawned server (default 3217)
 */
const { app, BrowserWindow, Tray, Menu, nativeImage, shell } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const PORT = process.env.LUMIVANE_PORT || "3217";
const EXTERNAL = process.env.LUMIVANE_URL;
const URL_ = EXTERNAL || `http://127.0.0.1:${PORT}`;
// In the packaged app the Next.js standalone server sits in the resources folder.
const PACKAGED = app.isPackaged;
const SERVER_ROOT = PACKAGED ? path.join(process.resourcesPath, "server") : path.join(__dirname, "server");
const SERVER_ENTRY = path.join(SERVER_ROOT, "server.js");
// Development: the repository root, where `next start` is used instead of the standalone build.
const DEV_ROOT = path.resolve(__dirname, "..");
// The data folder (settings, chats, generated media) stays with the user, so it
// survives an update of the app.
const DATA_DIR = process.env.LUMIVANE_DATA || path.join(app.getPath("userData"), "lumivane");
const WORKSPACE_DIR = process.env.WORKSPACE_DIR || path.join(app.getPath("userData"), "workspace");

let win = null;
let tray = null;
let server = null;
let bridge = null;
let quitting = false;

/* ───────── local connector ─────────
   When the desktop app is used with a cloud instance, the connector gives that
   instance access to this computer. It is started when a configuration exists:
   ~/.lumivane/bridge.json or the environment variables below. */
function bridgeConfig() {
  const file = path.join(process.env.LUMIVANE_DATA || path.join(app.getPath("home"), ".lumivane"), "bridge.json");
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    /* no configuration */
  }
  const cloud = process.env.LUMIVANE_BRIDGE_CLOUD || cfg.cloud;
  const token = process.env.LUMIVANE_BRIDGE_TOKEN || cfg.token;
  return cloud && token ? { cloud: String(cloud).replace(/\/+$/, ""), token } : null;
}

function startBridge() {
  const cfg = bridgeConfig();
  if (!cfg) return;
  // The connector script sits next to the Electron shell (packaged) or in the
  // repository (development).
  const script = fs.existsSync(path.join(__dirname, "bridge.js")) ? path.join(__dirname, "bridge.js") : path.join(DEV_ROOT, "scripts", "bridge.js");
  if (!fs.existsSync(script)) return;
  bridge = spawn(process.execPath, [script, "--cloud", cfg.cloud, "--token", cfg.token], {
    env: { ...process.env, LUMIVANE_DATA: process.env.LUMIVANE_DATA || DATA_DIR },
    stdio: "ignore",
    windowsHide: true,
  });
  bridge.on("exit", () => {
    bridge = null;
  });
}

function stopBridge() {
  if (bridge) {
    try {
      bridge.kill();
    } catch {
      /* already gone */
    }
    bridge = null;
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", () => showWindow());

function waitForServer(retries = 120) {
  return new Promise((resolve, reject) => {
    const tryOnce = (n) => {
      http
        .get(URL_ + "/api/health", (res) => {
          res.resume();
          if (res.statusCode === 200) resolve();
          else if (n > 0) setTimeout(() => tryOnce(n - 1), 1000);
          else reject(new Error("server did not become healthy"));
        })
        .on("error", () => (n > 0 ? setTimeout(() => tryOnce(n - 1), 1000) : reject(new Error("server not reachable"))));
    };
    tryOnce(retries);
  });
}

function startServer() {
  if (EXTERNAL) return;
  // The supervisor (server.js) launches the app and stops it when this process dies.
  const standalone = fs.existsSync(SERVER_ENTRY);
  server = spawn(process.execPath, [path.join(__dirname, "server.js"), standalone ? SERVER_ROOT : DEV_ROOT, PORT, String(process.pid), standalone ? "standalone" : "dev"], {
    cwd: standalone ? SERVER_ROOT : DEV_ROOT,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "production", PORT, LUMIVANE_DATA: DATA_DIR, WORKSPACE_DIR },
    stdio: "inherit",
  });
  server.on("exit", () => {
    server = null;
    if (!quitting) console.error("[lumivane] server exited");
  });
}

function stopServer() {
  if (server) {
    try {
      server.kill();
    } catch {
      /* already gone */
    }
    server = null;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 420,
    minHeight: 560,
    backgroundColor: "#090a0f",
    title: "Lumivane",
    icon: path.join(__dirname, "assets", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.loadURL(URL_ + "/playground");
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  // Close → hide to tray (server keeps running).
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function showWindow() {
  if (!win) createWindow();
  win.show();
  win.focus();
}

function quitAll() {
  quitting = true;
  stopServer();
  stopBridge();
  if (tray) tray.destroy();
  app.quit();
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, "assets", "tray.png"));
  tray = new Tray(icon);
  tray.setToolTip("Lumivane — running in the background");
  const menu = Menu.buildFromTemplate([
    { label: "Open Lumivane", click: showWindow },
    { label: "Open in browser", click: () => shell.openExternal(URL_) },
    { type: "separator" },
    {
      label: "Start with system",
      type: "checkbox",
      checked: app.getLoginItemSettings().openAtLogin,
      click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked }),
    },
    { type: "separator" },
    { label: "Quit Lumivane (stop server)", click: quitAll },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", showWindow);
  tray.on("double-click", showWindow);
}

/* Only one Lumivane may run at a time: two instances would share the same
   data folder and the same port. The second one gives way to the first. */
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}

app.whenReady().then(async () => {
  if (!isFirstInstance) return;
  startServer();
  startBridge();
  createTray();
  try {
    await waitForServer();
  } catch (e) {
    console.error("[lumivane]", e.message);
  }
  createWindow();
});

// Keep running in the tray when all windows are closed.
app.on("window-all-closed", () => {});
app.on("before-quit", () => {
  quitting = true;
  stopServer();
  stopBridge();
});

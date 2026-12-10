# Lumivane Desktop (system-tray build)

A browser‑installed PWA cannot live in the OS system tray, so Lumivane ships a tiny Electron shell:

* starts the Lumivane server (the Next.js standalone build) in the background,
* **closing the window hides it to the tray** — the server keeps running,
* tray menu: **Open Lumivane**, **Open in browser**, **Start with system**, **Quit** (stops the server completely).

## Build the installer

From the project root:

```bash
npm install
bash scripts/desktop/build.sh
```

The script builds the application with Next.js in *standalone* mode, collects the runtime files
(standalone server, traced dependencies, static assets, public folder), copies the Electron shell
next to them and runs **electron‑builder**. The result lands in `desktop/dist`:

| Platform | File |
|---|---|
| Windows | `Lumivane-2.5.0-Setup.exe` (NSIS installer) |
| macOS | `Lumivane-2.5.0.dmg` |
| Linux | `Lumivane-2.5.0.AppImage`, `lumivane-desktop_2.5.0_amd64.deb` |

`bash scripts/desktop/build.sh --dir` builds only the unpacked application (faster, for testing).

## Run it from the repository

```bash
cd desktop
npm install
npm start                      # dev: uses `next start` from the project root
LUMIVANE_URL=http://localhost:3000 npm start   # attach to a server that is already running
```

## Layout of the packaged app

```
Lumivane.exe              Electron shell
resources/app/             main.js, server.js (supervisor), assets
resources/server/          the Next.js standalone server + its dependencies
```

The data (settings, chats, API keys, generated media, workspaces) lives in the user profile
(`%APPDATA%/Lumivane` on Windows), so updating the app never loses anything.

> The PWA (Install button in the sidebar / browser “Install app”) works everywhere for the window
> experience; use this shell when you need the background‑server + tray behaviour.

Credit: Samir Uddin Ahmed.

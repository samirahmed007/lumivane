<div align="center">

<img src="public/icon.svg" width="96" height="96" alt="Lumivane logo" />

# Lumivane

### Multi‑provider AI router · Premium Playground · Agentic Workspace · Media Studio

**One app for every model you own — chat, code, images and video behind a single endpoint.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000?logo=next.js)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-087ea4?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript)](https://www.typescriptlang.org)
[![License](https://img.shields.io/badge/license-MIT-8b5cf6)](LICENSE)
[![Vercel](https://img.shields.io/badge/deploy-Vercel-000?logo=vercel)](https://vercel.com)

[Overview](#overview) · [Features](#features) · [Screens](#screens) · [Quick start](#quick-start) · [Desktop app](#desktop-app) · [Deployment](#deployment) · [Gateway API](#gateway-api) · [Configuration](#configuration) · [Architecture](#architecture) · [Author](#author)

</div>

---

## Overview

**Lumivane** is a self‑hostable AI control centre. It puts every provider you use — OpenAI‑compatible APIs, Anthropic‑style endpoints, free keyless image models, video engines — behind **one interface and one API**.

* **Route** every request through a fallback chain of providers and models.
* **Chat** in a premium Playground with streaming, tools, voice input, web search, skills and an agentic workspace.
* **Generate** images and clips in the Media Studio, with reference images, image‑to‑video, clip extension, comparison and a full‑screen preview.
* **Expose** everything you configured as an OpenAI‑ and Anthropic‑compatible `/v1` endpoint — usable from Claude Code, Cline, Codex, VS Code, Continue or your own script.
* **Install** it as a desktop app (system tray, own data folder) or run it in the cloud on Vercel.

No account, no cloud dependency, no key required to try it: the catalogue ships with free, keyless providers.

---

## Features

### 🧭 Routing & fallback
- Combos (named model routes) with an ordered list of targets and automatic failover.
- `auto` mode: the chain decides, the first answer wins, the rest are kept as a fallback.
- Per‑model toggles, "single attempt" switches, capability tests (chat / stream / tools / vision / reasoning) and automatic endpoint detection for custom providers.
- Any OpenAI‑compatible endpoint can be added in seconds: base URL, key, auth header, extra body fields.

### 💬 Playground
- Streaming answers with live reasoning, tool calls and a live todo plan.
- Voice input with automatic language detection, file attachments, pasted screenshots.
- Conversation search (Ctrl+F), branching, renaming, pinning, export to Markdown/JSON, auto titles.
- Agent mode: its own sandbox per chat — files, patching, search, shell, archives, publishing, web research and sub‑agents, with explicit permission prompts for installs and edits.

### 🎬 Media Studio
- Image generation with aspect ratios, styles, quality, seeds, negative prompts and reference images.
- Video generation with duration, resolution, image‑to‑video and **continuation from the last frame** (a parent/child chain that plays back as one sequence).
- Background queue: multi‑image batches render one after another, paced for free tiers, and survive a page reload.
- History with search, filters, favourites, A/B compare, 4‑up variations, **delete directly on the thumbnail**, **download directly from the thumbnail**, **full‑screen preview with its own download button** and a zip export of everything. Downloads arrive with a readable name (the prompt), not an internal id.
- Works with keyless providers out of the box (e.g. Pollinations) — no API key needed for a first image.

### 🔌 Gateway (`/v1`)
- `POST /v1/chat/completions` (OpenAI format, streaming) and `POST /v1/messages` (Anthropic format — works with Claude Code).
- `GET /v1/models`, `POST /v1/images/generations`, `POST /v1/videos` + `GET /v1/videos/{id}`.
- Your own API keys, created in the app; every request is logged with provider and model.

### 🧩 Extras
- **MCP client** — connect stdio, streamable‑HTTP or SSE servers, browse their tools and call them from a chat.
- **Skills** — a bundled catalogue plus your own; import a skill straight from a GitHub repository.
- **PWA** — install Lumivane as an app; on the desktop it lives in the system tray.
- **Theming** — dark, light and system, applied before the first paint (no flash).

---

## Screens

| Overview | Playground | Media Studio | Providers |
|---|---|---|---|
| ![Overview](docs/overview.png) | ![Playground](docs/playground.png) | ![Media Studio](docs/media-studio.png) | ![Providers](docs/providers.png) |

---

## Quick start

### Requirements
- **Node.js 20 LTS or newer** (developed and tested on Node 22/24)
- Optional: a PostgreSQL database, an S3‑compatible or Vercel Blob store (both are used automatically when configured)

### Run it locally

```bash
git clone https://github.com/samirahmed007/lumivane.git
cd lumivane
npm install
npm run dev
```

Open <http://localhost:3000>. That is all — the app seeds its providers, models, skills and MCP catalogue on the first start.

### Production build

```bash
npm run build
npm start          # http://localhost:3000
```

### Useful scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run typecheck` | TypeScript without emitting |
| `npm run lint` | ESLint (0 errors) |
| `bash scripts/desktop/build.sh` | Build the desktop installer (`.exe` / `.dmg` / AppImage) |

---

## Desktop app

The browser app cannot live in the system tray, so Lumivane ships a small Electron shell:

* starts the app (and its server) in the background,
* **closing the window hides it to the tray** — the server keeps running,
* tray menu: *Open Lumivane*, *Open in browser*, *Start with system*, *Quit (stops the server)*.

```bash
# from the project root
npm install && npm run build

# build the installer (Windows .exe, macOS .dmg, Linux AppImage/deb)
bash scripts/desktop/build.sh

# the installer lands in desktop/dist
```

| Windows | macOS | Linux |
|---|---|---|
| `desktop/dist/Lumivane-2.6.0-Setup.exe` | `desktop/dist/Lumivane-2.6.0.dmg` | `desktop/dist/Lumivane-2.6.0.AppImage` |

The desktop app keeps its data (settings, chats, keys, generated media, workspaces) in the user profile, so updating the app never loses anything.

> A step by step walkthrough of the desktop build lives in [`desktop/README.md`](desktop/README.md).

---

## Deployment

### Cloud (Vercel)

Lumivane runs on Vercel out of the box:

```bash
vercel link
vercel deploy --prod
```

For a **complete, durable** cloud installation (records in PostgreSQL, generated media in Vercel Blob) connect both stores:

```bash
# PostgreSQL (Neon) — writes DATABASE_URL
vercel install neon

# Vercel Blob — writes MEDIA_READ_WRITE_TOKEN
vercel storage create lumivane-media --type blob --access public
vercel storage connect lumivane-media --prefix MEDIA --auth token --add-rw-token
```

Without them Lumivane still runs, but the serverless file system is ephemeral: chats and media would disappear with the instance. **A public deployment therefore wants both.**

What works in the cloud: every page, the Playground (streaming, tools, web, skills, MCP), the full Media Studio, the `/v1` gateway, providers, routing, keys, settings and logs.

What needs a local file system ( desktop, self‑hosted server, or a Vercel machine with a persistent disk): the **agent workspace**, the **integrated terminal**, the **file browser** and **publishing a folder to a live URL**. Those endpoints answer with a clear message instead of failing in the middle of an operation.

### Self‑hosted (any server)

```bash
npm ci
npm run build
npm start          # PORT=3000 by default
```

Behind a reverse proxy, put it behind TLS and set an access code if the instance should not be public:

```bash
export LUMIVANE_ACCESS_CODE="a secret phrase"   # the visitor is asked for it once
```

Without the variable the site is completely open — no sign‑in, no account, no key.

---

## Gateway API

Point any OpenAI‑ or Anthropic‑compatible client at Lumivane. Create a key in **API Keys**, then:

```bash
# OpenAI format
curl "$LUMIVANE_URL/v1/chat/completions" \
  -H "Authorization: Bearer lmv-…" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"Hello!"}],"stream":true}'

# Anthropic format (Claude Code)
export ANTHROPIC_BASE_URL="$LUMIVANE_URL"
export ANTHROPIC_AUTH_TOKEN="lmv-…"
export ANTHROPIC_MODEL="auto"
claude
```

| Route | Purpose |
|---|---|
| `GET /v1/models` | every model, combo and route that is available |
| `POST /v1/chat/completions` | chat, streaming supported |
| `POST /v1/messages` | Anthropic format, streaming supported |
| `POST /v1/images/generations` | images (`b64_json` or `url`) |
| `POST /v1/videos` · `GET /v1/videos/{id}` | video jobs and their status |
| `GET /api/health` | health probe of the running instance |

---

## Configuration

Everything is optional — Lumivane works with an empty configuration.

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | – | PostgreSQL connection string. Without it the built‑in document store on disk is used. |
| `MEDIA_READ_WRITE_TOKEN` / `BLOB_READ_WRITE_TOKEN` | – | Vercel Blob token. Without it generated media is written to the local data folder. |
| `LUMIVANE_MEDIA_STORE` | `auto` | `fs` or `blob` — force where media is stored. |
| `LUMIVANE_DATA` | `~/.lumivane` | Data folder (settings, chats, media, workspaces). |
| `WORKSPACE_DIR` | `~/lumivane-workspace` | Workspace root for the agent and the terminal. |
| `LUMIVANE_ACCESS_CODE` | – | Optional access code. Unset = the site is public, no sign‑in. |
| `PORT` | `3000` | Port of the Next.js server. |

---

## Architecture

```
src/
  app/                 Next.js App Router — pages, the /api router and the /v1 gateway
  components/
    pages/             Overview · Playground · Studio · Providers · Routing · Gateway · MCP · Skills · Settings · About
    playground/        Composer, message list, workspace panel
  lib/
    providers.ts       Provider catalogue, endpoint detection, capability tests
    llm.ts             Model resolution, fallback chain, streaming
    runner.ts          The agent loop: tools, permissions, plan, compaction
    media.ts           Image & video generation, background queue
    blob.ts            Media storage (local file system or Vercel Blob)
    store.ts           Document store (embedded file store or PostgreSQL)
    workspace.ts       Sandbox projects, file operations, terminal
    mcp.ts             MCP client (stdio / HTTP / SSE)
    skills.ts          Skill catalogue and import
desktop/               Electron shell (tray app) + installer configuration
scripts/               Build, verification and release helpers
skills/                The bundled skill catalogue
docs/                  Screenshots used by this README
```

Storage is abstracted behind two tiny interfaces, which is what makes the same code run on a laptop and on a serverless platform:

* **records** → embedded document store (JSON, crash‑safe) or PostgreSQL,
* **media** → local files or Vercel Blob.

---

## Verification

The repository ships the scripts used to check the app before a release:

```bash
bash scripts/verify_studio.sh     # Media Studio end to end (image, video, extend, sequence)
bash scripts/publish/verify-public.sh   # the packaged site, end to end
```

---

## Author

**Samir Uddin Ahmed** — design, architecture and code.

<sub>Built with Next.js, React, TypeScript and Tailwind CSS.</sub>

## License

Released under the [MIT License](LICENSE).

<sub>© 2025 Samir Uddin Ahmed. Lumivane is an independent project and is not affiliated with any model provider.</sub>

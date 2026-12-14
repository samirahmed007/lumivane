<div align="center">

<img src="public/icon.svg" width="96" height="96" alt="Lumivane logo" />

# Lumivane

### Multi‑provider AI gateway · LLM router · Agent studio · Image & video studio · MCP client

**One app for every model you own — chat, code, images and video behind a single, OpenAI‑compatible endpoint.**

[![Live demo](https://img.shields.io/badge/live%20demo-lumivane--mu.vercel.app-7c5cff?logo=vercel&logoColor=white)](https://lumivane-mu.vercel.app)
[![Deploy to Vercel](https://img.shields.io/badge/deploy-Vercel-000?logo=vercel&logoColor=white)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsamirahmed007%2Flumivane.git)
[![Vercel deployment](https://img.shields.io/badge/vercel-lumivane--mu.vercel.app-000?logo=vercel&logoColor=white)](https://lumivane-mu.vercel.app)
[![GitHub stars](https://img.shields.io/github/stars/samirahmed007/lumivane?style=social)](https://github.com/samirahmed007/lumivane/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/samirahmed007/lumivane?style=social)](https://github.com/samirahmed007/lumivane/network/members)
[![Next.js](https://img.shields.io/badge/Next.js-16-000?logo=next.js)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-087ea4?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwindcss)](https://tailwindcss.com)
[![Electron](https://img.shields.io/badge/desktop-Electron-47848F?logo=electron&logoColor=white)](https://www.electronjs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-8b5cf6)](LICENSE)

[**🌐 Open the live app**](https://lumivane-mu.vercel.app) · [**🚀 Deploy your own copy in one click**](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsamirahmed007%2Flumivane.git) · [**🖥️ Download the desktop app**](#desktop-app) · [**📖 Docs & API**](#gateway-api)

</div>

---

## What is Lumivane?

**Lumivane** is a self‑hostable **AI control centre** — an *AI gateway*, *LLM router*, *chat playground*, *agent workspace* and *media studio* in one application.

It puts every provider you use behind **one interface and one API**:

| If you want… | Lumivane gives you… |
|---|---|
| One URL for all your models | an **OpenAI‑compatible** `/v1/chat/completions` and an **Anthropic‑compatible** `/v1/messages` endpoint |
| A fallback when a provider is down | **combos** — ordered chains of provider + model with automatic failover |
| A serious chat UI | the **Playground**: streaming, voice input, attachments, search, branching, export, tools |
| An agent that really works | the **agent workspace**: files, patches, shell, plan, web research, sub‑agents, **MCP** tools, **skills** |
| Images and video in the same place | the **Media Studio**: text‑to‑image, image‑to‑video, clip extension, comparison, full screen |
| To use it from Claude Code, Cline or Codex | the same gateway, with your own API keys |
| To run it yourself | one `npm install`, or one click on Vercel, or a Windows/macOS/Linux desktop app |

No account, no cloud dependency and **no key required to try it**: the catalogue ships with free, keyless providers.

---

## 🔎 Keywords

> **AI gateway, LLM router, multi‑provider AI dashboard, OpenAI‑compatible proxy, Anthropic API proxy, Claude Code proxy, AI chat playground, ChatGPT alternative, self‑hosted AI, AI agent workspace, MCP client (Model Context Protocol), AI skills engine, text‑to‑image studio, image‑to‑video, free AI image generator, prompt library, fallback chain, model router, AI observability, Next.js AI app, Electron desktop AI app, Vercel AI deployment, PostgreSQL AI backend**

<sub>Search terms for this repository: <code>ai gateway</code> · <code>llm router</code> · <code>openai api proxy</code> · <code>anthropic compatible api</code> · <code>claude code proxy</code> · <code>ai chat ui</code> · <code>ai agent</code> · <code>mcp client</code> · <code>text to image</code> · <code>self hosted ai</code></sub>

---

## Features

### 🧭 Routing & fallback
- **Combos** (named model routes) with an ordered list of targets and automatic failover.
- `auto` mode: the chain decides, the first answer wins, the rest stay as a fallback.
- Per‑model toggles, "single attempt" switches, capability tests (chat / stream / tools / vision / reasoning) and automatic endpoint detection for custom providers.
- Any OpenAI‑compatible endpoint can be added in seconds: base URL, key, auth header, extra body fields.
- **“Create & auto‑configure”** detects the endpoints of a new provider (chat, models, image, video), fetches its models and reports the result — with the reason when it fails.
- The **way of sending the key** is found by itself: Bearer, `x-api-key`, `api-key`, the raw key or the key in the URL are tried one after the other, and the one that works is kept for the chat, the image and the video. A key that was copied with “Bearer ” in front of it or with quotes around it is cleaned.
- A **fetch never throws the catalogue away**: the models that are already there keep their state (enabled, tested, custom) and the capabilities of the answer (tools, vision, reasoning, the token limits) are read from every kind of provider.
- The **stored API key** is shown masked and can be revealed, hidden again or removed (with an undo). A configuration is kept until it is really changed.

### 💬 Playground
- Streaming answers with live reasoning, tool calls and a live todo plan.
- Voice input with automatic language detection, file attachments, pasted screenshots.
- Conversation search (Ctrl+F), branching, renaming, pinning, export to Markdown/JSON, auto titles.
- Agent mode: its own sandbox per chat — files, patching, search, shell, archives, publishing, web research and sub‑agents, with explicit permission prompts for installs and edits.
- The agent works with **many models**: a model that can call tools natively is driven that way, every other model uses the text protocol of Lumivane (every usual argument format is understood). A model that runs in circles is stopped and the run ends with a summary.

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

## Deployment

### ☁️ Live (Vercel)

The public instance runs the current release and needs **no account and no access code**:

| | |
|---|---|
| **Live app** | <https://lumivane-mu.vercel.app> |
| **Vercel project** | <https://vercel.com/samirahmed007-gmailcoms-projects/lumivane> |
| **One‑click deploy** | <https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsamirahmed007%2Flumivane.git> |

A one‑click deploy copies this repository into your own Vercel account and starts a fresh instance.

### Deploy your own copy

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

The **workspace** of a cloud instance lives in the media store — the files are encrypted, the commands run in the container — so the agent, the file tree, the terminal, the preview and publishing all work without a local disk. To let the agent work on **your own** computer (your folders, your tools, your projects), run the **local connector** on that computer.

> **If the media store is not available** (a suspended store, a missing token), Lumivane does not break: the files of the workspace and the assets of the Media Studio then go into the database of the instance — encrypted, with the same key. The agent, the skills, the workspace and the media keep working, and the Overview page explains what happened.

### 🔌 Local connector (cloud → your computer)

A cloud deployment has no access to your disk. The connector is a small program that runs on your computer, keeps the connection to the instance open and carries out the file and shell commands for the agent, the skills, the terminal and the workspace. Nothing of your machine is reachable without the shared token.

```bash
# 1. In the app: Settings → Local connector → "Set up the connector" (creates the token)
# 2. On your computer:
node scripts/bridge.js --cloud https://your-instance.vercel.app --token lmv-…
```

The connector can also read `~/.lumivane/bridge.json`:

```json
{ "cloud": "https://your-instance.vercel.app", "token": "lmv-…" }
```

Settings shows which machines are connected, which one is in use and lets you change the token. The desktop app starts the connector automatically.

### 🏠 Self‑hosted (any server)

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
    version.ts         The single source of truth for the version and the changelog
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
node scripts/smoke.mjs http://localhost:3001   # 32 checks: providers, chat, agent, stop/resume, workspace, skills, gateway
node scripts/agent-tools.mjs http://localhost:3001   # the tool protocol with every usable provider
node scripts/test-toolparse.mjs   # every argument format of the tool protocol
node scripts/test-plan-auth.mjs   # the plan of the agent and the cleaning of the key
node scripts/test-custom-provider.mjs http://localhost:3001   # a custom provider against a real HTTP server (every way of sending the key)
node scripts/fresh-release.mjs http://localhost:3001   # back to a fresh state (no test chats, no test media, no test providers)
bash scripts/verify_studio.sh     # Media Studio end to end (image, video, extend, sequence)
bash scripts/publish/verify-public.sh   # the packaged site, end to end
```

The smoke test walks through a **running** instance (laptop, desktop app, self‑hosted server or the published deployment) and uses the real providers — no mocks. The models are tried one after the other, so a provider that is at its rate limit does not fail the whole run. Only the free providers without a key are used (free‑ai, Pollinations); a private provider of the user is never touched.

**A release is fresh.** The installer, the deployment and the repository never carry a test chat, a generated image or a custom provider — `scripts/fresh-release.mjs` brings a running instance back to that state.

---

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, the coding style and how to get a change merged.

## Author

**Samir Uddin Ahmed** — design, architecture and code.

<sub>Built with Next.js, React, TypeScript and Tailwind CSS.</sub>

## License

Released under the [MIT License](LICENSE).

<sub>© 2025 Samir Uddin Ahmed. Lumivane is an independent project and is not affiliated with any model provider.</sub>

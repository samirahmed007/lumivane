export const APP_NAME = "Lumivane";
export const APP_TAGLINE = "AI Gateway · Agent Studio · Media Studio";
export const APP_VERSION = "2.8.0";
export const APP_AUTHOR = "Samir Uddin Ahmed";

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "2.8.0",
    date: "2026-12-12",
    title: "Custom providers really work · the agent works with more models",
    items: [
      "Fixed: the button “Create & auto-configure” of a custom provider did nothing — the form was read before it was sent and the error was swallowed. The provider is now created, the endpoints are detected, the models are fetched, and the result is reported (with the reason when it fails).",
      "Fixed: a failure in the providers, the routing, the skills, the MCP, the settings and the media studio was silently ignored. Every error is now shown to the user.",
      "The agent works with many more models: the tool list in the prompt is short and clear, and the reminder to call a tool stands at the end of the prompt. Verified with APIsFreeLLM (free-ai) and Pollinations (openai-fast) — write, read and list really run.",
      "Fixed: “npm install” and other commands failed in the cloud with “ENOENT: mkdir '/home/…'”. The container now has a writable home and cache folder, so the tools work.",
      "The commands of the cloud wait for their result, so they are no longer killed half way, and the functions of the deployment may run up to 300 seconds.",
      "The agent is told when the workspace lives in the cloud: the packages do not survive there, the local connector is needed for a real build.",
      "The desktop app ships the local connector and starts it when it is configured.",
      "The files of a cloud workspace and the assets of the Media Studio now have a second place: when the media store of the deployment is not available (a suspended store), everything goes into the database of the instance — encrypted, with the same key. The agent, the skills, the workspace and the media keep working; the app shows what happened.",
      "The models of a provider are never thrown away by a fetch: the models that are already there keep their state (enabled, tested, custom) and the capabilities of the new answer (tools, vision, reasoning, the token limits) are read from every provider, so the agent knows what a model can do.",
      "The stored API key is shown masked and can be revealed, hidden again or removed — with an undo. The existing configuration is kept until something is really changed.",
      "The agent cannot run in circles any more: the same call three times in a row, one tool that takes over the whole run and a hard limit of 60 tool calls per run end the run with a summary instead of burning the budget.",
      "Fixed: the paths of the cloud workspace are read the same way everywhere — \".\", \"./src/app.ts\" and \"src/app.ts\" are the same place, so the agent finds the files it has just written.",
      "The test scripts try the models one after the other, so a provider that is at its rate limit no longer fails the whole test run.",
      "The storage never throws records away any more: one write at a time per collection and a file that cannot be read is an error instead of an empty collection. A custom provider, a chat or a setting cannot be lost by a second write.",
      "The desktop app runs only once: a second start gives way to the window that is already open, so the two can no longer write into the same data folder.",
      "A release can be brought back to a fresh state with one command: `node scripts/fresh-release.mjs <url>` removes the chats, the generated media and the providers of the tests — the built-in providers, the skills and the settings stay.",
      "The tests use only the free providers without a key (free-ai, Pollinations): a private provider of the user stays untouched.",
      "A custom provider works with every provider: the key is cleaned (a key that was copied with “Bearer ” in front of it or with quotes around it is accepted now) and the way of sending it is found by itself — Bearer, x-api-key, api-key, the raw key or the key in the URL are tried one after the other. The way that worked is kept, so the chat, the image and the video use it as well.",
      "The endpoints of a custom provider are detected more completely: the chat path (chat/completions, v1, api, openai, …), the models path and the image and video paths are probed until the provider answers. The reason of a failure names the ways of sending the key that were tried.",
      "The plan of the agent understands every format a model writes: “- [ ] text”, “- [x] text”, “1. text”, “- text”, “TODO: text”, “✔ text” and a JSON list — the plan of the user is never empty because of the format.",
      "Every model of every provider has a button that copies its id.",
      "The stored API key stays in the API key field itself — masked, or in the clear when it is revealed (Reveal key / Hide key / Remove key with an undo). It is not written a second time below the field.",
      "Version 2.8.0 across the project.",
    ],
  },
  {
    version: "2.7.0",
    date: "2026-12-11",
    title: "Works in the cloud · local connector · fixed tool calls",
    items: [
      "The cloud deployment is now fully usable: the workspaces live in the media store (encrypted), commands run in the container, and every page — agent, skills, terminal, files, preview, publishing, Media Studio and the /v1 gateway — works without a local disk.",
      "New local connector: a small program that runs on your computer and carries out the file and shell commands for a cloud deployment. Settings shows the status, the shared token and the connected machines; the connector is started with “node scripts/bridge.js --cloud <address> --token <token>”. The desktop app starts it automatically.",
      "Agent tools: models that can call tools natively are now driven that way, every other model uses the text protocol of Lumivane. Arguments are read correctly no matter which of the usual formats the model writes.",
      "Fixed: a running answer could not be stopped — the stop button only closed the window of the browser. The request is now really aborted on the server.",
      "Fixed: after an interruption the conversation can be continued: the “Continue” button picks up the same answer with the same settings.",
      "Providers: a custom provider can be created and saved again, the models can be fetched from it, and the stored API key is kept until it is really changed — the key can now also be removed.",
      "The workspace shows where its files live: this computer, the cloud or a connected machine.",
      "Published sites are served from wherever they were published — the data folder, the media store or the connected machine.",
    ],
  },
  {
    version: "2.6.0",
    date: "2026-12-10",
    title: "Download any asset · version 2.6 across the project",
    items: [
      "Download straight from the history: every finished thumbnail has its own download button next to the delete button (the prompt is shown while the pointer is over it).",
      "The full-screen preview has a download button as well, so a finished image or clip can be saved while it is shown full screen.",
      "Downloads now arrive with a readable name — the words of the prompt plus the id, with the right extension — instead of an internal file name. Large files that are served straight from the media store are saved as well instead of opening in a new tab.",
      "The version number is kept in one place and is used everywhere: the app, the About page, the package, the desktop installer and the documentation.",
    ],
  },
  {
    version: "2.5.0",
    date: "2026-12-10",
    title: "Media Studio fixes · full-screen preview · cloud deployment",
    items: [
      "Media Studio: the welcome canvas no longer overflows when the history already holds results. The canvas is now bounded by the visible area, the text wraps instead of pushing the card behind the history panel, and nothing is cut off on smaller screens.",
      "Delete straight from the history: every thumbnail has its own delete button (the first click arms it, the second one removes the asset and its file). The favourite marker and the extension badge no longer sit on top of each other.",
      "Full-screen preview for every finished image and clip — in the app window and in the browser's own full-screen mode. ESC or the close button leaves it.",
      "“Back” returns from an open asset to the welcome canvas, so the studio always has a way back to a blank creation.",
      "Cloud deployment: the app now stores its records in PostgreSQL and its generated media in Vercel Blob when those are available (a laptop keeps everything on disk as before). The workspace, terminal and file browser announce themselves as unavailable where there is no local file system instead of failing silently.",
      "Fixed: the API keys page could break when its data failed to load (a hook was called after an early return).",
      "Desktop installer: the Windows setup now ships the complete application (server, assets and dependencies) and keeps its data in the user profile, so an update never loses chats, keys or generated media.",
    ],
  },
  {
    version: "2.4.0",
    date: "2026-12-09",
    title: "Free skill names · Media Studio rebuild · cleaner panels and theme loading",
    items: [
      "Skill names are now unique. The built-in that was called Caveman is named Blunt, so “caveman” is free: import or create the original community Caveman skill and it stays a skill of its own — it never replaces a built-in and is never replaced by one. Creating or renaming a skill to a name already in use is rejected with a clear message, an import that clashes gets a numeric suffix, and stored data migrates by itself (the old built-in record is removed, customised instructions are kept, chats follow the rename).",
      "Skill import no longer depends on GitHub's API alone: when its anonymous request limit is reached, the importer reads the skill file from its usual location in the repository.",
      "Skills page: category tabs with counts, named switches and delete buttons, and “Use in Playground” now carries the command into the composer (it used to be lost on navigation).",
      "Media Studio rebuilt: it always opens on a blank creation with a live preview of the output frame, starter ideas and quick actions; the controls and history are inline, resizable panels with one collapse button each; clips can be extended from their last frame and a whole extend chain plays back as one sequence; A/B compare lets you pick the second image; deleting asks for a second click.",
      "Playground: the chat history is an inline, resizable panel between the navigation and the conversation — one button collapses it completely instead of letting it cover the navigation.",
      "Providers page: the provider list is an inline sidebar with search, selection bar on top and collapsible category groups; selecting a provider opens its full configuration and model management.",
      "Code blocks can be shown again with “Show” while a task is still running; collapsing and expanding during streaming follows your choice instead of waiting for the run to finish.",
      "Themes: loading the app with Light or System selected no longer reports a hydration mismatch, and more surfaces that stayed dark or white in the wrong theme follow the theme.",
    ],
  },
  {
    version: "2.3.0",
    date: "2026-12-08",
    title: "Themes · pro message actions · perfect rendering · Media Studio rebuild",
    items: [
      "Theme system: Dark, Light and System (follows the OS) with a pre-paint bootstrap so there is no flash, a segmented picker in the sidebar, a full picker in Settings and the preference persisted across tabs and restarts. Every surface, code block, table, badge, switch and highlight theme follows the active theme.",
      "Message actions rebuilt: Good / Bad response buttons on every answer (persisted with the message) and a “…” overflow menu with copy as text, copy as Markdown, export to file, regenerate, branch into a new chat, read aloud, translation prompt and delete.",
      "Message metadata: provider and model, generation time, date + time and token consumption on every answer — providers that do not report usage are estimated locally and clearly marked as an estimate.",
      "Code blocks now stay collapsed while the answer is still streaming, auto-expand the moment a run (tool) starts, and can be collapsed and expanded again afterwards — with wrap, copy, copy-as-Markdown, download and save-to-workspace controls.",
      "Rendering upgrades: Mermaid diagrams are rendered as real SVG, markdown tables get a sticky header and horizontal scroll, images degrade gracefully when a host is unreachable, and external links open safely in a new tab with a link marker.",
      "Media Studio opens on a clean “Create something new” canvas with prompt starters and a strip of recent creations — it never jumps back to the last generation. Video clips can now be extended from their last frame, with selectable extra length and clear parent/child lineage.",
      "Providers page redesigned: a collapsible left rail with categories, counts, search, per-provider enable switches and bulk select/disable, and a full configuration panel for the selected provider (connection, auto-detect, fetch models, per-model management and capability tests).",
      "Every collapse / expand control now uses a professional panel icon instead of a bare chevron.",
      "Built-in style skills: Terse (concise replies) and Ultracave; user-edited built-in skills are never overwritten by app updates. The former Caveman built-in was renamed in 2.4.0.",
    ],
  },
  {
    version: "2.2.0",
    date: "2026-12-08",
    title: "Permissioned installs · workspace artifacts · premium Studio",
    items: [
      "Package installs now always ask: npm/pip/cargo/apt/brew/npx-downloads/git clone and friends pause the agent for an explicit decision — never auto-approved, never covered by the edit timeout.",
      "Deleting a chat now cleans up after itself: the managed workspace folder is erased, its processes are stopped and the project record is removed. Local folders are only unlinked — your own files are never touched.",
      "Workspace artifacts panel: every project file surfaced as a first-class deliverable with type, size, line count and age — searchable, filterable, openable and downloadable.",
      "Full-text search inside workspace files (grep) with clickable file:line results.",
      "Playground: auto-titled conversations, find-in-conversation (Ctrl+F) with match navigation, conversation branching from any message, and export to Markdown/JSON.",
      "Media Studio: 12-template prompt library, 4-up variations with seed locking, A/B compare slider, seed copy, and one-click export of every asset as a zip.",
      "Background image queue: multi-image requests now render as a paced background job that survives a reload, with per-image status, automatic free-tier pacing and per-item error reporting instead of losing a whole batch to one flaky response.",
      "Workspace header now shows storage usage, and a single button deletes the workspace (with a clear warning about what is erased vs. kept).",
      "Self-healing project registry: workspaces whose folder vanished no longer linger as ghost entries.",
    ],
  },
  {
    version: "2.1.0",
    date: "2026-12-07",
    title: "Self-hosted storage · never-stalling agent · app-root detection",
    items: [
      "Zero-dependency storage: Lumivane now runs on its own embedded document store when no DATABASE_URL is present — Postgres is used automatically when configured.",
      "Agent runs can no longer stall on a permission prompt: managed-workspace edits auto-approve after a configurable timeout (live countdown in the chat), while local folders always require an explicit answer.",
      "Workspace app-root detection: projects the agent scaffolds in a subfolder are detected, shown in the file tree and opened automatically.",
      "Real PWA icon set (192/512/maskable/apple-touch) + Electron desktop icons so the app installs correctly and the tray build starts.",
      "POSIX shell parity on Windows: workspace commands run through Git Bash when available, so agent commands behave the same on every machine.",
      "Overview rebuilt as a system dashboard (live stats, gateway endpoints, runtime/storage status, recent chats and media).",
      "Agent prompt hardening: projects are scaffolded into the workspace root, built-in skills stay in sync with the shipped catalog.",
      "Dev-server origin allowlist so HMR and the UI work from localhost, 127.0.0.1 or the LAN address.",
    ],
  },
  {
    version: "2.0.0",
    date: "2026-08-01",
    title: "Agent Workspace · MCP · Long-horizon engine",
    items: [
      "Server-side durable runs: agent work continues if you close or reload the tab; the chat re-attaches to the live stream.",
      "Long-horizon engine: automatic continuation on length cut-offs, stalled/unclosed output recovery, retry + fallback chain, automatic context compaction.",
      "Agentic toolbox: files, patch apply (with permission), search, shell, web search/fetch, plan to-do list with progress bar, sub-agents, skills, MCP, archives, publish.",
      "Own workspace per chat session (managed folder) + local project folders with permission prompts.",
      "Workspace panel: Monaco editor, live file refresh, preview, publish, integrated collapsible terminal.",
      "Real MCP client (stdio / streamable HTTP / SSE) with connection status fields, built-in free MCP servers and free remote MCP presets.",
      "Skills engine: built-in skills adapted from Claude Code / Z.AI style workflows, custom skills, GitHub import (for example the community Caveman skill).",
      "Gateway: OpenAI-compatible /v1/chat/completions, Anthropic-compatible /v1/messages (Claude Code), images, videos, models, custom combo models.",
      "Media Studio: image + video with reference attachments, image-to-video, video extension, history gallery.",
      "New free providers: apisfreellm, Pollinations, ch.at, LLM7 and more, plus capability testing for every model.",
    ],
  },
  {
    version: "1.5.0",
    date: "2026-06-12",
    title: "Premium Playground",
    items: [
      "Composer '+' menu with files / thinking / web / agent modes, paste screenshots, voice input with language selection.",
      "Chat history panel (rename / delete / resize / collapse), categorized searchable model picker.",
      "Custom combine models with ordered fallback targets, API key manager.",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-04-20",
    title: "Initial release",
    items: ["Multi-provider router, editable providers, model fetch, enable/disable, PWA install support."],
  },
];

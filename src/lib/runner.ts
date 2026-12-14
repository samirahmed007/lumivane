import fs from "node:fs";
import { completeChat, estTokens, resolveRef, StreamBroken, streamChat } from "./llm";
import { applyEv } from "./reduce";
import * as store from "./store";
import { log, errMsg } from "./logbuf";
import { listSkills } from "./skills";
import { callMcp, mcpCatalogText } from "./mcp";
import { fetchUrlText, webSearch } from "./web";
import { extractBlocks } from "./codemeta";
import { BLOCK_PARAMS, findToolCall, normalizeArgs, parseToolBlock, toolBlockSpan } from "./toolparse";
import { parsePlan } from "./plan";
import * as ws from "./workspace";
import { mimeOf } from "./paths";
import type { Att, Chat, Ev, Msg, Part, Project, Settings, Skill } from "./types";

type LlmMsg = {
  role: "user" | "assistant" | "tool" | "system";
  content: string | { type: string; text?: string; image_url?: { url: string } }[];
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
};
type ToolPart = Extract<Part, { type: "tool" }>;
type Flags = { thinking?: boolean; web?: boolean; agent?: boolean };

export interface Run {
  id: string;
  chatId: string;
  chat: Chat;
  status: "running" | "done" | "error" | "stopped";
  events: Ev[];
  listeners: Set<(ev: Ev, i: number) => void>;
  ac: AbortController;
  approvals: Map<string, (r: { allow: boolean; always?: boolean }) => void>;
  msg: Msg;
  startedAt: number;
  lastPersist: number;
  persisting?: Promise<void>;
  projectId?: string;
}

const g = globalThis as typeof globalThis & { __lmvRuns?: Map<string, Run> };
const runs = (g.__lmvRuns ??= new Map());
export const getRun = (id: string) => runs.get(id);
export const activeRunForChat = (chatId: string) => [...runs.values()].find((r) => r.chatId === chatId && r.status === "running");

function emit(run: Run, ev: Ev) {
  applyEv(run.msg, ev);
  run.events.push(ev);
  for (const l of run.listeners) l(ev, run.events.length - 1);
  if (Date.now() - run.lastPersist > 2500) void persist(run);
}

async function persist(run: Run) {
  run.lastPersist = Date.now();
  const prev = run.persisting ?? Promise.resolve();
  run.persisting = prev.then(async () => {
    run.chat.updatedAt = Date.now();
    await store.put("chats", run.chat.id, run.chat).catch((e) => log("error", "runner", "Persist failed", errMsg(e)));
  });
  return run.persisting;
}

export function subscribe(run: Run, from: number, cb: (ev: Ev, i: number) => void) {
  for (let i = from; i < run.events.length; i++) cb(run.events[i], i);
  run.listeners.add(cb);
  return () => run.listeners.delete(cb);
}

export function stopRun(id: string) {
  const r = runs.get(id);
  if (!r || r.status !== "running") return false;
  r.ac.abort(new Error("stopped by user"));
  for (const [, res] of r.approvals) res({ allow: false });
  return true;
}

export function approveTool(runId: string, toolId: string, allow: boolean, always?: boolean) {
  const r = runs.get(runId);
  const cb = r?.approvals.get(toolId);
  if (!cb) return false;
  cb({ allow, always });
  return true;
}

/* ───────────── Sink (batches text deltas) ───────────── */
interface Sink {
  text(d: string): void;
  think(d: string): void;
  emit(ev: Ev): void;
  flush(): void;
}
function mkSink(run: Run): Sink {
  let tb = "";
  let tt = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (tb) {
      const d = tb;
      tb = "";
      emit(run, { t: "text", d });
    }
    if (tt) {
      const d = tt;
      tt = "";
      emit(run, { t: "think", d });
    }
  };
  const sched = () => {
    if (!timer) timer = setTimeout(flush, 35);
  };
  return {
    text(d) {
      if (tt) flush();
      tb += d;
      sched();
    },
    think(d) {
      if (tb) flush();
      tt += d;
      sched();
    },
    emit(ev) {
      flush();
      emit(run, ev);
    },
    flush,
  };
}

/* ───────────── Prompts & tool protocol ───────────── */
const TOOL_DOCS: Record<string, string> = {
  list_files: `list_files — list a directory.\n<tool name="list_files">\n<path>.</path>\n<recursive>false</recursive>\n</tool>`,
  read_file: `read_file — read a text file (optionally a line range).\n<tool name="read_file">\n<path>src/index.ts</path>\n<start_line>1</start_line>\n<end_line>200</end_line>\n</tool>`,
  write_file: `write_file — create a NEW file or fully replace one. Always write the COMPLETE file, never placeholders.\n<tool name="write_file">\n<path>src/app/page.tsx</path>\n<content>\n...entire file...\n</content>\n</tool>`,
  apply_patch: `apply_patch — edit an EXISTING file with SEARCH/REPLACE blocks (preferred over rewriting). The user is asked to approve. SEARCH must match the file text exactly. Several blocks allowed.\n<tool name="apply_patch">\n<path>src/app/page.tsx</path>\n<diff>\n<<<<<<< SEARCH\nold lines\n=======\nnew lines\n>>>>>>> REPLACE\n</diff>\n</tool>`,
  delete_path: `delete_path — delete a file/folder.\n<tool name="delete_path">\n<path>old.txt</path>\n</tool>`,
  move_path: `move_path — rename/move.\n<tool name="move_path">\n<from>a.txt</from>\n<to>b.txt</to>\n</tool>`,
  search_files: `search_files — regex search across files.\n<tool name="search_files">\n<pattern>useState</pattern>\n<path>src</path>\n<include>*.tsx</include>\n</tool>`,
  run_command: `run_command — run a shell command in the workspace terminal (bash). Foreground commands wait for completion (installs/builds can take minutes). For dev servers / long-running processes set background true (use a port 4100-4199). Output is shown to the user live in the Terminal panel. Package installs (npm/pip/cargo/… install, npx downloads, git clone) and any command in a LOCAL folder pause for the user's permission — if denied, do not retry; continue without the dependency.\n<tool name="run_command">\n<command>npm install</command>\n<cwd>.</cwd>\n<background>false</background>\n<timeout>1800</timeout>\n</tool>`,
  stop_process: `stop_process — stop a background process by pid.\n<tool name="stop_process">\n<pid>1234</pid>\n</tool>`,
  web_search: `web_search — search the web (free).\n<tool name="web_search">\n<query>next.js 16 app router caching</query>\n</tool>`,
  fetch_url: `fetch_url — fetch a web page as text.\n<tool name="fetch_url">\n<url>https://example.com</url>\n</tool>`,
  update_plan: `update_plan — publish/refresh the live to-do plan shown to the user with a progress bar. [ ]=todo [~]=doing [x]=done. Send the FULL list every time, one item per line ("- [x] Scaffold project" and "- Scaffold project" both work).\n<tool name="update_plan">\n<items>\n- [x] Scaffold project\n- [~] Build dashboard UI\n- [ ] Run build & verify\n</items>\n</tool>`,
  load_skill: `load_skill — load the full instructions of a skill from the catalog.\n<tool name="load_skill">\n<name>fullstack</name>\n</tool>`,
  spawn_subagent: `spawn_subagent — delegate a focused sub-task to an isolated sub-agent with its own context (roles: explore = read-only codebase research, research = web research, coder = implements a self-contained change, reviewer = reviews/tests). Returns its report.\n<tool name="spawn_subagent">\n<role>explore</role>\n<task>Find where authentication is implemented and summarise it.</task>\n</tool>`,
  mcp_call: `mcp_call — call a tool of an MCP server from the MCP catalog below.\n<tool name="mcp_call">\n<server>deepwiki</server>\n<tool>ask_question</tool>\n<args>{"repoName":"vercel/next.js","question":"..."}</args>\n</tool>`,
  create_archive: `create_archive — zip files/folders for the user to download (node_modules/.git excluded).\n<tool name="create_archive">\n<paths>\nsrc\npackage.json\n</paths>\n<name>my-project</name>\n</tool>`,
  extract_archive: `extract_archive — extract a .zip/.tar/.tgz inside the workspace.\n<tool name="extract_archive">\n<path>uploads/project.zip</path>\n<dest>project</dest>\n</tool>`,
  publish_site: `publish_site — publish a static folder (must contain index.html) to a live URL.\n<tool name="publish_site">\n<dir>out</dir>\n</tool>`,
};
const ALL_TOOLS = Object.keys(TOOL_DOCS);
/** Tools that need a workspace on disk (not available in a cloud deployment). */
const WORKSPACE_TOOLS = new Set(["list_files", "read_file", "write_file", "apply_patch", "delete_path", "move_path", "search_files", "run_command", "stop_process", "spawn_subagent", "create_archive", "extract_archive", "publish_site"]);
const ROLE_TOOLS: Record<string, string[]> = {
  explore: ["list_files", "read_file", "search_files", "web_search", "fetch_url", "mcp_call", "load_skill"],
  research: ["web_search", "fetch_url", "mcp_call", "load_skill"],
  reviewer: ["list_files", "read_file", "search_files", "run_command", "web_search", "fetch_url", "mcp_call"],
  coder: ALL_TOOLS.filter((t) => !["spawn_subagent", "update_plan", "publish_site"].includes(t)),
};

/** The tools in one line each — short enough that a weak model keeps the whole list in mind. */
const TOOL_SUMMARY: Record<string, string> = {
  list_files: "list_files(path?, recursive?) — list the files of a folder",
  read_file: "read_file(path, start_line?, end_line?) — read a text file",
  write_file: "write_file(path, content) — create a file or replace it completely",
  apply_patch: "apply_patch(path, diff) — change an existing file; diff holds SEARCH/REPLACE blocks:\n    <<<<<<< SEARCH\n    old lines\n    ========\n    new lines\n    >>>>>>> REPLACE",
  delete_path: "delete_path(path) — delete a file or a folder",
  move_path: "move_path(from, to) — rename or move",
  search_files: "search_files(pattern, path?, include?) — search inside the files",
  run_command: "run_command(command, cwd?, background?, timeout?) — run a shell command; background=true for servers",
  stop_process: "stop_process(pid) — stop a background process",
  web_search: "web_search(query) — search the web",
  fetch_url: "fetch_url(url) — read a web page as text",
  update_plan: "update_plan(items) — the plan, one line per item: '- [ ] text', '- [x] text' or '- text'",
  load_skill: "load_skill(name) — load the instructions of a skill",
  spawn_subagent: "spawn_subagent(role, task) — delegate a sub-task (role: explore, research, coder, reviewer)",
  mcp_call: "mcp_call(server, tool, args) — call a tool of an MCP server",
  create_archive: "create_archive(paths, name) — zip files for the user",
  extract_archive: "extract_archive(path, dest) — unpack an archive",
  publish_site: "publish_site(dir) — publish a static folder to a live URL",
};

function protocol(tools: string[], mcp: string, skills: Skill[]) {
  return `# TOOL PROTOCOL (mandatory)
You act through tools — a tool call is the ONLY way to read, write or run something. Never claim that a tool ran when it did not.

Write ONE tool call at the very END of your message (nothing may follow it) and then stop:

<tool name="write_file">
<path>notes.md</path>
<content>hello world</content>
</tool>

Rules:
- One tool per message. The result comes in the next message as <tool_result> — never write a result yourself.
- The parameter names and the block above are exact; the values are raw text.
- Do not describe a tool call in words — always write the block.

# AVAILABLE TOOLS
${tools.map((t) => `- ${TOOL_SUMMARY[t] || t}`).join("\n")}
${mcp ? `\n# MCP CATALOG (call with mcp_call: server :: tool(args))\n${mcp}\n` : ""}
${skills.length ? `\n# SKILL CATALOG (load_skill name)\n${skills.map((s) => `- ${s.name}: ${s.description}`).join("\n")}\n` : ""}`;
}

/**
 * The short list of the tools — used when the provider sends the tools as
 * real functions. The model then calls them through the interface of the
 * conversation and must not write the XML form.
 */
function toolList(tools: string[]) {
  return `# TOOLS
The tools of this conversation are sent to you as real functions. Call them through that interface — one call at a time, with the arguments of the tool. Do NOT write the XML form below: a call that is written as text is not executed.
Never invent a tool result: the result arrives in the next message.

${tools
  .map((t) => {
    const d = TOOL_DEFS[t];
    return d ? `- ${t}: ${d.desc} (${Object.entries(d.params).map(([k, v]) => `${k}${v.required ? "" : "?"}`).join(", ")})` : `- ${t}`;
  })
  .join("\n")}`;
}

const AGENT_RULES = `# HOW YOU WORK (Lumivane Agent)
You are an autonomous senior software engineer with FULL access to a sandboxed workspace (files + a real bash terminal + internet). You build, install, run, test and fix until the task is truly complete.
1. NARRATE: before every tool call write one short sentence of what you are about to do and why; after a result, one short sentence of what it achieved (or what failed and your fix). Keep it natural, no filler.
2. PLAN: for any multi-step task your FIRST action is update_plan (4-12 verifiable items). Update it after finishing each item (mark done, set next to doing). Never leave items unfinished unless truly blocked.
3. LONG-HORIZON: keep going until the entire task is done and verified — do not stop midway, do not ask for permission to continue, do not restart finished work. If your output limit cuts you off, you will be asked to continue: resume exactly where you stopped. For very long jobs keep notes in .lumivane/PROGRESS.md (goal, done, next) so work survives context compaction; read it first if it exists.
4. FILES: use write_file for new files (complete content, no TODO placeholders, no "rest of file" shortcuts). Write a file in ONE call with its FULL content — HTML, JSX, TSX, CSS and shell code with tags inside are fine, the tool reads them whole. Every file is read back after it is written: if the tool says it does not match what you sent, write it again (in smaller parts if it is very long). For existing files use apply_patch (SEARCH/REPLACE) — do not rewrite whole files. Split very large files into modules. ALL project files belong directly in the workspace root — never create a nested project folder unless the user asks for one (scaffold with \`npx create-next-app@latest . ...\`, where the dot means THIS folder).
5. EXECUTE: install dependencies with run_command (e.g. npm install — NODE_ENV is development, devDependencies install). **Installing packages or toolchains ALWAYS requires the user's permission** — the run pauses and asks. If they deny, never retry: write the code by hand, drop the dependency, or tell them exactly what to install. Prefer non-interactive flags (--yes). Start servers with background=true on ports 4100-4199, then verify with curl. After building anything, RUN it (build/test/start) and fix every error. Read error output carefully; fix root causes.
5b. LOCAL FOLDERS: when the workspace is a LOCAL folder on the user's machine, every write, patch, delete and command needs their permission too. Their files are real — never delete or overwrite anything you did not create, and never run destructive commands.
6. VERIFY: finish only after you have evidence (build passes, server responds, tests green). Final message: a concise summary of what was built, how to run it, where the preview is (port) and anything left.
7. Be honest: report failures plainly. Never claim something works without having run it. Do not delete user data outside the workspace. No sudo.`;

function baseSystem(ctx: Ctx, mode: "chat" | "agent", tools: string[]) {
  const date = new Date().toString();
  const parts: string[] = [];
  parts.push(`You are Lumivane, a premium AI assistant created for Samir Uddin Ahmed's Lumivane platform. Current date/time: ${date}.`);
  if (ctx.settings.systemPrompt) parts.push(`# USER INSTRUCTIONS\n${ctx.settings.systemPrompt}`);
  if (mode === "agent") {
    parts.push(AGENT_RULES);
    if (ctx.project) parts.push(`# WORKSPACE\nProject folder: ${ctx.project.name} (${ctx.project.kind === "local" ? "LOCAL folder on the user's machine — be careful, changes are real" : ctx.project.kind === "cloud" ? "workspace in the cloud" : "managed workspace"}). All paths are relative to it. OS: ${process.platform}. Node ${process.version}.`);
  } else {
    parts.push(`# STYLE\nAnswer helpfully in well-structured Markdown. Give COMPLETE answers; never truncate code or write "rest unchanged". When you output a complete file use a fenced block whose info string carries the path, e.g. \`\`\`tsx title="src/App.tsx" — those blocks can be saved to the user's workspace. If you run out of space you will be asked to continue; continue seamlessly inside the same code block.`);
  }
  if (ctx.flags.thinking) parts.push(`# THINKING MODE\nBefore answering, reason carefully step by step inside <think>...</think> tags (private scratchpad), then give the final answer after the closing tag.`);
  for (const s of ctx.activeSkills) parts.push(`# ACTIVE SKILL: /${s.name} — ${s.title}\n${s.instructions}`);
  if (tools.length) {
    // The provider sends the tools as real functions: the model calls them
    // through that interface. Otherwise the XML protocol is used — it works
    // with every model.
    parts.push(ctx.nativeTools ? toolList(tools) : protocol(tools, ctx.mcpText, mode === "agent" ? ctx.allSkills.filter((s) => s.enabled) : []));
    if (ctx.nativeTools && ctx.mcpText) parts.push(`# MCP CATALOG (call with mcp_call: server :: tool(args))\n${ctx.mcpText}`);
    if (ctx.nativeTools && mode === "agent" && ctx.allSkills.some((s) => s.enabled)) parts.push(`# SKILL CATALOG (load_skill name)\n${ctx.allSkills.filter((s) => s.enabled).map((s) => `- ${s.name}: ${s.description}`).join("\n")}`);
    if (!ctx.nativeTools) {
      // The last thing the model reads is the reminder — weak models forget the
      // protocol when the prompt is long.
      parts.push(`# YOUR NEXT MESSAGE
Do not describe the work in words. Write the tool call itself and nothing after it:
<tool name="write_file">
<path>example.txt</path>
<content>hello</content>
</tool>`);
    }
  }
  return parts.join("\n\n");
}

/* ───────────── Tool block parsing ───────────── */
interface ParsedTool {
  name: string;
  args: Record<string, string>;
  complete: boolean;
}
export { parseToolBlock };

/* ───────────── Tool schemas (native tool calling) ───────────── */
interface ToolParam {
  type: "string" | "number" | "boolean";
  desc: string;
  required?: boolean;
}
/** The parameters of every tool — used when a provider supports native tool calls. */
const TOOL_DEFS: Record<string, { desc: string; params: Record<string, ToolParam> }> = {
  list_files: { desc: "List the files and folders of a directory of the workspace.", params: { path: { type: "string", desc: "Folder relative to the workspace root ('.' is the root)." }, recursive: { type: "string", desc: "'true' to list every file below the folder." } } },
  read_file: { desc: "Read a text file of the workspace, optionally only a range of lines.", params: { path: { type: "string", desc: "File relative to the workspace root.", required: true }, start_line: { type: "number", desc: "The first line to read (1 = the beginning)." }, end_line: { type: "number", desc: "The last line to read." } } },
  write_file: { desc: "Create a new file or replace a whole one. Always write the complete content.", params: { path: { type: "string", desc: "File relative to the workspace root.", required: true }, content: { type: "string", desc: "The complete content of the file.", required: true } } },
  apply_patch: { desc: "Change an existing file with SEARCH/REPLACE blocks. The user approves the change.", params: { path: { type: "string", desc: "File relative to the workspace root.", required: true }, diff: { type: "string", desc: "The blocks, each as <<<<<<< SEARCH … ======= … >>>>>>> REPLACE.", required: true } } },
  delete_path: { desc: "Delete a file or a folder of the workspace.", params: { path: { type: "string", desc: "What to delete, relative to the workspace root.", required: true } } },
  move_path: { desc: "Rename or move a file or a folder.", params: { from: { type: "string", desc: "The current path.", required: true }, to: { type: "string", desc: "The new path.", required: true } } },
  search_files: { desc: "Search the workspace for a regular expression.", params: { pattern: { type: "string", desc: "The regular expression to look for.", required: true }, path: { type: "string", desc: "Only search below this folder." }, include: { type: "string", desc: "Only files matching this pattern, e.g. *.tsx." } } },
  run_command: { desc: "Run a shell command in the workspace terminal.", params: { command: { type: "string", desc: "The command line.", required: true }, cwd: { type: "string", desc: "The folder to run it in." }, background: { type: "string", desc: "'true' for a server that keeps running." }, timeout: { type: "number", desc: "Seconds to wait for the command." } } },
  stop_process: { desc: "Stop a background process of the workspace.", params: { pid: { type: "number", desc: "The process id.", required: true } } },
  web_search: { desc: "Search the web (free).", params: { query: { type: "string", desc: "What to look for.", required: true } } },
  fetch_url: { desc: "Fetch a web page as text.", params: { url: { type: "string", desc: "The address of the page.", required: true } } },
  update_plan: { desc: "Publish the live to-do plan of the user. One line per item, like '- [ ] do something'.", params: { items: { type: "string", desc: "The whole list, one item per line.", required: true } } },
  load_skill: { desc: "Load the full instructions of a skill of the catalog.", params: { name: { type: "string", desc: "The name of the skill, without the slash.", required: true } } },
  spawn_subagent: { desc: "Delegate a focused sub-task to an isolated sub-agent and get its report.", params: { role: { type: "string", desc: "explore, research, coder or reviewer." }, task: { type: "string", desc: "What the sub-agent should do.", required: true } } },
  mcp_call: { desc: "Call a tool of one of the MCP servers of the catalog.", params: { server: { type: "string", desc: "The server of the catalog.", required: true }, tool: { type: "string", desc: "The tool of that server.", required: true }, args: { type: "string", desc: "The arguments of the tool as a JSON object." } } },
  create_archive: { desc: "Zip files or folders of the workspace so the user can download them.", params: { paths: { type: "string", desc: "The folders or files to zip, one per line." }, name: { type: "string", desc: "The name of the archive." } } },
  extract_archive: { desc: "Extract a .zip, .tar or .tgz of the workspace.", params: { path: { type: "string", desc: "The archive, relative to the workspace root.", required: true }, dest: { type: "string", desc: "Where to extract it." } } },
  publish_site: { desc: "Publish a static folder of the workspace to a live URL.", params: { dir: { type: "string", desc: "The folder with the built site (it must contain index.html)." } } },
};

/** The tool list in the format the OpenAI-compatible API expects. */
export function nativeToolSchema(names: string[]) {
  return names
    .filter((n) => TOOL_DEFS[n])
    .map((n) => ({
      type: "function",
      function: {
        name: n,
        description: TOOL_DEFS[n].desc,
        parameters: {
          type: "object",
          properties: Object.fromEntries(Object.entries(TOOL_DEFS[n].params).map(([k, v]) => [k, { type: v.type, description: v.desc }])),
          required: Object.entries(TOOL_DEFS[n].params).filter(([, v]) => v.required).map(([k]) => k),
        },
      },
    }));
}

function toolXml(name: string, args: Record<string, string>, maxArg = 100000) {
  return `<tool name="${name}">\n${Object.entries(args).map(([k, v]) => `<${k}>${BLOCK_PARAMS.has(k) ? "\n" : ""}${v.length > maxArg ? v.slice(0, maxArg) + `\n…[${v.length - maxArg} chars omitted from history; re-read the file if needed]` : v}${BLOCK_PARAMS.has(k) ? "\n" : ""}</${k}>`).join("\n")}\n</tool>`;
}

/* ───────────── Context ───────────── */
interface Ctx {
  run: Run;
  chat: Chat;
  settings: Settings;
  ref: string;
  flags: Flags;
  project?: Project;
  sink: Sink;
  allowAll: boolean;
  depth: number;
  allSkills: Skill[];
  activeSkills: Skill[];
  mcpText: string;
  plan: { text: string; status: "todo" | "doing" | "done" }[];
  signal: AbortSignal;
  vision: boolean;
  ctxWindow: number;
  compactSlack: number;
  /** The provider sends the tools as real functions (the model proved it can). */
  nativeTools: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const CONT = "Your previous message was cut off before it finished. Continue EXACTLY from where it stopped — output only the remaining text. Do not repeat anything already written, do not add a preface, and do not re-open code fences or tool tags that are already open.";

function partialLen(full: string, markers: string[], from: number) {
  let best = 0;
  for (const mk of markers) {
    const max = Math.min(mk.length - 1, full.length - from);
    for (let k = max; k > best; k--) {
      if (full.endsWith(mk.slice(0, k))) {
        best = k;
        break;
      }
    }
  }
  return best;
}

interface Turn {
  full: string;
  text: string;
  tool?: ParsedTool;
  toolId?: string;
  finish: string;
  unclosed: boolean;
  /** The name of a tool call that was cut off by the provider. */
  truncated?: string;
  /** The tool calls the model sent with the native tool calling of the provider. */
  native?: NativeCall[];
}
export interface NativeCall {
  id: string;
  name: string;
  args: Record<string, string>;
  /** The provider cut the arguments off — the call is not carried out. */
  truncated?: boolean;
}

/** Read the arguments of a native tool call (a JSON string). */
function parseNativeArgs(raw: string): Record<string, string> {
  const s = String(raw || "").trim();
  if (!s) return {};
  try {
    const o = JSON.parse(s);
    if (o && typeof o === "object") return normalizeArgs(o as Record<string, unknown>);
  } catch {
    /* not json */
  }
  // a model that answered with a loose list of key=value pairs
  const args: Record<string, string> = {};
  for (const m of s.matchAll(/["']?([\w.-]+)["']?\s*[:=]\s*"([^"]*)"/g)) args[m[1]] = m[2];
  if (!Object.keys(args).length) for (const m of s.matchAll(/([\w.-]+)\s*=\s*'([^']*)'/g)) args[m[1]] = m[2];
  return args;
}

async function llmTurn(ctx: Ctx, system: string, msgs: LlmMsg[], o: { tools: boolean; sink: Sink; quiet?: boolean; toolNames?: string[]; native?: boolean; onToolOpen?: (name: string) => string; onToolProgress?: (id: string, chars: number, tail: string) => void }): Promise<Turn> {
  const { sink } = o;
  let full = "";
  let emitted = 0;
  let mode: "text" | "think" = "text";
  let toolStart = -1;
  let toolId: string | undefined;
  let complete = false;
  let lastProg = 0;
  let cont = 0;
  let emptyRetries = 0;
  let stopRetries = 0;
  let finish = "stop";
  let usageSeen = false;
  let promptChars = 0;
  /* The stream broke in the middle of the response. */
  let broken = false;
  const MAXCONT = 80;
  // The markers a model can use to start a tool call. Every one of them hides
  // the call from the answer and shows the tool card instead.
  const TOOL_MARKERS = ["<tool name=", "<function=", "<tool_call>", "[TOOL_CALL]"];
  const markers = o.tools ? [...TOOL_MARKERS, "<think>", "</think>"] : ["<think>", "</think>"];
  // Native tool calling: used when the provider understands the "tools" field.
  const toolSchema = o.native && o.tools && ctx.nativeTools && o.toolNames?.length ? nativeToolSchema(o.toolNames) : undefined;
  const nativeCalls: NativeCall[] = [];
  const emitText = (s: string) => {
    if (!s || o.quiet) return;
    if (mode === "think") sink.think(s);
    else sink.text(s);
  };
  const proc = (final: boolean) => {
    while (toolStart < 0) {
      let best = -1;
      let bm = "";
      for (const mk of markers) {
        const i = full.indexOf(mk, emitted);
        if (i >= 0 && (best < 0 || i < best)) {
          best = i;
          bm = mk;
        }
      }
      if (best >= 0) {
        emitText(full.slice(emitted, best));
        if (TOOL_MARKERS.includes(bm)) {
          toolStart = best;
          emitted = best;
        } else {
          emitted = best + bm.length;
          mode = bm === "<think>" ? "think" : "text";
        }
        continue;
      }
      const safe = final ? full.length : full.length - partialLen(full, markers, emitted);
      emitText(full.slice(emitted, safe));
      emitted = safe;
      break;
    }
    if (toolStart >= 0) {
      if (!toolId) {
        // The card is created as soon as the name of the tool is known — a
        // half-written name would show the wrong tool.
        const h = /<tool\s+name\s*=\s*["']?([\w.-]+)|<function\s*=\s*([\w.-]+)|<tool_call\s*>|\[TOOL_CALL\]\s*([\w.-]+)/i.exec(full.slice(toolStart, toolStart + 160));
        const guess = h ? h[1] || h[2] || h[3] : "";
        if (guess && ALL_TOOLS.includes(guess) && o.onToolOpen) toolId = o.onToolOpen(guess);
      }
      if (toolId && o.onToolProgress && Date.now() - lastProg > 450) {
        lastProg = Date.now();
        o.onToolProgress(toolId, full.length - toolStart, full.slice(-1400));
      }
      // The block is finished when its closing tag arrives.
      const span = toolBlockSpan(full.slice(toolStart));
      if (span && (span.style === "bracket" ? final : blockLooksClosed(full.slice(toolStart), span.style))) complete = true;
    }
  };
  let pending = "";
  let dedupe = false;
  const feed = (d: string) => {
    if (dedupe) {
      pending += d;
      if (pending.length < 300) return;
      d = dedupeOverlap(full, pending);
      pending = "";
      dedupe = false;
    }
    full += d;
    restartCheck();
    proc(false);
  };
  // A model that re-opens the same tool call while continuing abandons its earlier partial block: drop the stale part.
  const restartCheck = () => {
    if (toolStart < 0) return;
    if (full.indexOf("</tool>", toolStart) >= 0) return;
    for (const mk of TOOL_MARKERS) {
      const i2 = full.indexOf(mk, toolStart + mk.length);
      if (i2 > 0) {
        log("info", "runner", "Model restarted its tool call during continuation — discarding the stale partial block");
        full = full.slice(0, toolStart) + full.slice(i2);
        return;
      }
    }
  };

  for (;;) {
    if (ctx.signal.aborted) throw new Error("aborted");
    const reqMsgs: LlmMsg[] = cont === 0 && !full ? msgs : [...msgs, { role: "assistant", content: full }, { role: "user", content: `${CONT}\nYour message currently ends exactly with:\n«${full.slice(-220)}»\nContinue immediately after that point (do NOT start a new tool call or restart the file).` }];
    promptChars = system.length + reqMsgs.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 0), 0);
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    ctx.signal.addEventListener("abort", onAbort);
    let got = false;
    finish = "stop";
    dedupe = cont > 0;
    pending = "";
    try {
      for await (const ev of streamChat(ctx.ref, { messages: [{ role: "system", content: system }, ...reqMsgs], max_tokens: ctx.settings.maxOutputTokens ? Math.min(32768, ctx.settings.maxOutputTokens * 2 ** Math.floor(cont / 3)) : undefined, tools: toolSchema, signal: ac.signal, onToolsUnsupported: () => { ctx.nativeTools = false; } })) {
        if (ev.k === "route") {
          if (!o.quiet) sink.emit({ t: "meta", model: { providerId: ev.p.id, providerName: ev.p.name, modelId: ev.m.id, ref: ctx.ref, label: ev.m.name || ev.m.id } });
        } else if (ev.k === "text") {
          got = true;
          feed(ev.d);
          if (complete) {
            ac.abort();
            break;
          }
        } else if (ev.k === "reasoning") {
          got = true;
          if (!o.quiet) sink.think(ev.d);
        } else if (ev.k === "tool_calls") {
          // The provider sent real tool calls — they are used as they are.
          got = true;
          for (const c of ev.calls) {
            if (!c.name) continue;
            const id = c.id || `call_${nativeCalls.length + 1}`;
            /* The arguments of a call that the provider cut off are not
               valid JSON — such a call is not carried out (a half file would
               be worse than no file). */
            try {
              const o = JSON.parse(String(c.args || ""));
              nativeCalls.push({ id, name: c.name, args: normalizeArgs(o as Record<string, unknown>), truncated: false });
            } catch {
              nativeCalls.push({ id, name: c.name, args: parseNativeArgs(c.args), truncated: true });
            }
          }
          complete = true;
          ac.abort();
          break;
        } else if (ev.k === "finish") {
          finish = ev.reason;
          if (!o.quiet && ev.usage) {
            if (ev.usage.prompt || ev.usage.completion) usageSeen = true;
            sink.emit({ t: "usage", prompt: ev.usage.prompt, completion: ev.usage.completion });
          }
        }
      }
    } catch (e) {
      if (ctx.signal.aborted) throw new Error("aborted");
      if (!complete) {
        if (e instanceof StreamBroken || got) {
          broken = true;
          log("warn", "runner", "Stream broke mid-response — will continue", errMsg(e));
        } else throw e;
      }
    } finally {
      ctx.signal.removeEventListener("abort", onAbort);
    }
    if (dedupe && pending) {
      full += dedupeOverlap(full, pending);
      pending = "";
      dedupe = false;
      proc(false);
    }
    if (complete) break;
    if (cont > 0 && !got) break;
    if ((finish === "length" || broken) && cont < MAXCONT) {
      cont++;
      sink.emit({ t: "status", text: `Output cut off by the provider — continuing from where it stopped (#${cont})…` });
      if (broken) await sleep(800);
      continue;
    }
    if (!got && !full.trim()) {
      if (emptyRetries++ < 3) {
        sink.emit({ t: "status", text: "Empty response — retrying…" });
        await sleep(1200 * emptyRetries);
        continue;
      }
      throw new Error("The model returned an empty response several times.");
    }
    const unclosedTool = toolStart >= 0 && !complete && !findToolCall(full.slice(toolStart), lastToolName(ctx));
    const oddFence = !o.tools && ((full.match(/```/g) || []).length % 2 === 1);
    if ((unclosedTool || oddFence) && stopRetries < 2 && cont < MAXCONT) {
      stopRetries++;
      cont++;
      sink.emit({ t: "status", text: "Response looked unfinished — asking the model to continue…" });
      continue;
    }
    break;
  }
  proc(true);
  sink.emit({ t: "status", text: "" });
  // Providers that omit usage are estimated locally (~4 chars per token) so the
  // UI can still report token consumption honestly (flagged as an estimate).
  if (!o.quiet && !usageSeen) {
    const completion = Math.ceil(full.length / 4);
    const prompt = Math.ceil(promptChars / 4);
    if (completion || prompt) sink.emit({ t: "usage", prompt, completion, estimated: true });
  }
  let tool: ParsedTool | undefined;
  let truncatedTool: string | undefined;
  let text = full;
  let fullTrim = full;
  /* The response was cut off (the token limit or a broken connection): a tool
     call that ends in the middle of a file must NOT be carried out — the
     model has to send it again, complete. */
  const cut = finish === "length" || broken || cont > 0;
  if (toolStart >= 0) {
    text = full.slice(0, toolStart);
    const span = toolBlockSpan(full.slice(toolStart));
    const block = span ? full.slice(toolStart, toolStart + span.end) : full.slice(toolStart);
    fullTrim = full.slice(0, toolStart) + block;
    // The tolerant parser understands every format a model may use.
    const p = parseToolBlock(block, lastToolName(ctx));
    if (p) {
      // A block that is not closed is still used when it can be read — many
      // models leave the closing tag out. But when the response was cut off,
      // the content is incomplete and the call is refused.
      const closed = p.complete || p.style === "function" || p.style === "argkv" || p.style === "json";
      const truncated = cut && !p.complete;
      if (closed && p.name && !truncated) {
        tool = p;
        // the card of the tool is created now that its name is known
        if (!toolId && o.onToolOpen) toolId = o.onToolOpen(p.name);
      } else if (truncated && p.name && o.onToolOpen && !toolId) {
        // The card is shown, but the call is not carried out.
        toolId = o.onToolOpen(p.name);
        truncatedTool = p.name;
      }
    }
  }
  return { full: fullTrim, text, tool, toolId, finish, unclosed: toolStart >= 0 && !tool, truncated: truncatedTool, native: nativeCalls.length ? nativeCalls : undefined };
}

/** The closing tag of a tool block. */
function spanEndTag(style: string) {
  if (style === "xml") return "</tool>";
  if (style === "function") return "</function>";
  if (style === "tool_call") return "</tool_call>";
  return "";
}

/**
 * Is the tool block finished? Most models close their block, some leave the
 * closing tag out — then the block ends with the last parameter.
 */
function blockLooksClosed(tail: string, style: string): boolean {
  if (style === "xml") return tail.includes("</tool>");
  if (style === "tool_call") return /<\/tool_call\s*>/i.test(tail);
  if (style === "function") {
    if (/<\/function\s*>/i.test(tail)) return true;
    /* The content of a parameter may contain lines that look like the end of
       the block (the <html> of a file that is written). As long as a
       parameter is open, the block is not closed. */
    const opens = [...tail.matchAll(/<parameter\s*=\s*[\w.-]+\s*>/gi)].length;
    const closes = [...tail.matchAll(/<\/parameter\s*>/gi)].length;
    if (opens > closes) return false;
    // the parameters are complete when a line follows that is not a parameter
    for (const line of tail.split(/\r?\n/).slice(1)) {
      const l = line.trim();
      if (!l) continue;
      if (!/^<parameter\s*=/i.test(l)) return true;
    }
    return false;
  }
  return false;
}

/** The tool that was used last in this chat — the fallback when a model forgets the name of its call. */
function lastToolName(ctx: Ctx): string {
  for (let i = ctx.chat.messages.length - 1; i >= 0; i--) {
    const m = ctx.chat.messages[i];
    for (let k = m.parts.length - 1; k >= 0; k--) {
      const p = m.parts[k];
      if (p.type === "tool" && p.name) return p.name;
    }
  }
  return "";
}

function dedupeOverlap(full: string, add: string) {
  const max = Math.min(300, add.length, full.length);
  for (let k = max; k >= 12; k--) if (full.endsWith(add.slice(0, k))) return add.slice(k);
  return add;
}

/* ───────────── History ───────────── */
const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, Math.floor(n * 0.7)) + `\n…[${s.length - n} chars truncated]…\n` + s.slice(-Math.floor(n * 0.25)) : s);

async function attachInfo(ctx: Ctx, atts: Att[] | undefined, inline: boolean): Promise<{ text: string; images: string[] }> {
  if (!atts?.length) return { text: "", images: [] };
  const lines: string[] = [];
  const images: string[] = [];
  for (const a of atts) {
    lines.push(`- ${a.path || a.name} (${a.type || "file"}, ${Math.round(a.size / 1024)} KB)${a.extracted ? ` — ${a.extracted}` : ""}`);
    if (!ctx.project || !a.path) continue;
    try {
      if (a.isImage || a.type?.startsWith("image/")) {
        if (ctx.vision) {
          const data = await ws.readBinary(ctx.project, a.path, 6_000_000);
          if (data) images.push(`data:${a.type || mimeOf(a.path)};base64,${data.toString("base64")}`);
        }
      } else if (inline) {
        const r = await ws.readText(ctx.project, a.path, 60_000);
        if (!r.binary) lines.push("```\n" + r.content.slice(0, 40000) + "\n```");
      }
    } catch {
      /* unreadable */
    }
  }
  return { text: `\n\n[Attached files — saved in the workspace]\n${lines.join("\n")}`, images };
}

async function buildHistory(ctx: Ctx, upto: number, agent: boolean): Promise<LlmMsg[]> {
  const out: LlmMsg[] = [];
  const msgs = ctx.chat.messages.slice(0, upto);
  const lastImgIdx = new Set(msgs.map((m, i) => (m.attachments?.some((a) => a.isImage) ? i : -1)).filter((i) => i >= 0).slice(-3));
  for (let idx = 0; idx < msgs.length; idx++) {
    const m = msgs[idx];
    if (m.role === "user") {
      const t = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
      const ai = await attachInfo({ ...ctx, vision: ctx.vision && lastImgIdx.has(idx) }, m.attachments, !agent);
      const text = t + ai.text;
      out.push({ role: "user", content: ai.images.length ? [{ type: "text", text }, ...ai.images.map((u) => ({ type: "image_url", image_url: { url: u } }))] : text });
    } else {
      let acc = "";
      // Native tool calls of one answer belong together: one assistant message
      // with all the calls, then one result message per call.
      let nativeGroup: Extract<Part, { type: "tool" }>[] = [];
      const flushNative = () => {
        if (!nativeGroup.length) return;
        const calls = nativeGroup.filter((p) => p.meta?.callId).map((p) => ({ id: String(p.meta!.callId), type: "function" as const, function: { name: p.name, arguments: JSON.stringify(p.args || {}) } }));
        if (calls.length) {
          out.push({ role: "assistant", content: acc, tool_calls: calls });
          acc = "";
          for (const p of nativeGroup) out.push({ role: "tool", tool_call_id: String(p.meta!.callId), name: p.name, content: trunc(p.output || p.summary || "(no output)", idx < msgs.length - 3 ? 1500 : 6000) });
        }
        nativeGroup = [];
      };
      for (const p of m.parts) {
        if (p.type === "text") {
          flushNative();
          acc += p.text;
        } else if (p.type === "tool" && p.status !== "pending") {
          const old = idx < msgs.length - 3;
          if (p.meta?.native && p.meta?.callId) {
            nativeGroup.push(p);
            continue;
          }
          flushNative();
          acc += (acc ? "\n" : "") + toolXml(p.name, p.args, old ? 1200 : 20000);
          out.push({ role: "assistant", content: acc });
          out.push({ role: "user", content: `<tool_result name="${p.name}">\n${trunc(p.output || p.summary || "(no output)", old ? 1500 : 6000)}\n</tool_result>` });
          acc = "";
        }
      }
      flushNative();
      if (m.status === "stopped" || m.status === "error") acc += `\n\n[This reply was interrupted${m.error ? `: ${m.error.slice(0, 160)}` : " by the user"}]`;
      if (acc.trim()) out.push({ role: "assistant", content: acc });
    }
  }
  // merge same-role neighbours (tool results and native calls stay untouched)
  const merged: LlmMsg[] = [];
  for (const m of out) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role && last.role !== "tool" && !last.tool_calls && !m.tool_calls && typeof last.content === "string" && typeof m.content === "string") last.content += "\n\n" + m.content;
    else merged.push({ ...m });
  }
  while (merged.length && merged[0].role !== "user") merged.shift();
  return merged;
}

const msgLen = (m: LlmMsg) => (typeof m.content === "string" ? m.content.length : m.content.reduce((a, c) => a + (c.text?.length || 0) + (c.image_url ? 2500 : 0), 0));
const totalTokens = (system: string, msgs: LlmMsg[]) => estTokens(system) + Math.ceil(msgs.reduce((a, m) => a + msgLen(m), 0) / 3.3);

async function maybeCompact(ctx: Ctx, system: string, msgs: LlmMsg[]): Promise<LlmMsg[]> {
  const limit = ctx.ctxWindow * ctx.settings.compactThreshold * ctx.compactSlack;
  if (totalTokens(system, msgs) <= limit || msgs.length < 5) return msgs;
  ctx.sink.emit({ t: "status", text: "Context window nearly full — compacting earlier conversation…" });
  let keep = Math.min(4, msgs.length - 2);
  while (keep < msgs.length - 1 && msgs[msgs.length - keep].role !== "assistant") keep++;
  const first = msgs[0];
  const mid = msgs.slice(1, msgs.length - keep);
  const tail = msgs.slice(msgs.length - keep);
  const flat = (m: LlmMsg) => `${m.role.toUpperCase()}: ${typeof m.content === "string" ? m.content : m.content.map((c) => c.text || "[image]").join(" ")}`;
  let transcript = mid.map((m) => trunc(flat(m), 2500)).join("\n\n");
  if (transcript.length > 70000) transcript = transcript.slice(0, 20000) + "\n…\n" + transcript.slice(-48000);
  let summary = "";
  try {
    const r = await completeChat(ctx.ref, {
      messages: [
        { role: "system", content: "You compress an AI agent's working transcript into a dense briefing so the agent can continue the task seamlessly. Preserve: the user's goal and constraints, decisions, exact file paths created/modified, commands run and their key results, errors and fixes, current plan state, and precise next steps. Be factual; no fluff. Max 900 words." },
        { role: "user", content: `Transcript to compress:\n\n${transcript}` },
      ],
      max_tokens: 1800,
      signal: ctx.signal,
    });
    summary = r.text.trim();
  } catch (e) {
    log("warn", "runner", "Compaction summary failed; using heuristic compaction", errMsg(e));
  }
  if (!summary) summary = `(automatic heuristic compaction)\n` + mid.map((m) => trunc(flat(m), 400)).join("\n").slice(-9000);
  if (ctx.plan.length) summary += `\n\nCurrent plan:\n${ctx.plan.map((p) => `- [${p.status === "done" ? "x" : p.status === "doing" ? "~" : " "}] ${p.text}`).join("\n")}`;
  const firstText = typeof first.content === "string" ? first.content : first.content.map((c) => c.text || "").join("\n");
  const rebuilt: LlmMsg[] = [{ role: "user", content: `${firstText}\n\n[CONTEXT COMPACTED — briefing of the work so far]\n${summary}\n\nContinue the task from where you left off. Do not redo finished work.` }, ...tail];
  if (rebuilt[1] && rebuilt[1].role === "user") rebuilt.splice(1, 0, { role: "assistant", content: "Understood. Continuing from the briefing." });
  ctx.sink.emit({ t: "status", text: `Context compacted: ${mid.length} earlier messages condensed into a briefing.` });
  log("info", "runner", `Context compacted (${msgs.length} → ${rebuilt.length} messages)`);
  // if compaction cannot get under the limit (tiny window / huge system prompt) relax the trigger to avoid thrashing
  if (totalTokens(system, rebuilt) > limit) ctx.compactSlack = Math.min(4, ctx.compactSlack * 1.5);
  // last resort: still too big → shrink tail tool results
  if (totalTokens(system, rebuilt) > ctx.ctxWindow * 0.9) for (const m of rebuilt) if (typeof m.content === "string" && m.content.length > 6000) m.content = trunc(m.content, 6000);
  return rebuilt;
}

/* ───────────── Tools ───────────── */
async function approval(ctx: Ctx, toolId: string, kind: "edit" | "write-new" | "delete" | "command" | "install", title: string, diff?: string): Promise<boolean> {
  const local = ctx.project?.kind === "local";
  const explicit = ctx.allowAll; // only set by the user clicking "Allow all for this run"
  // Package installs / toolchain downloads touch the machine itself: they are
  // NEVER auto-approved (no timeout, no setting, no project allow-all).
  const isInstall = kind === "install";
  const auto = explicit || (!isInstall && !local && ctx.settings.autoApproveEdits && (kind === "edit" || kind === "write-new"));
  const need = isInstall ? !explicit : local ? !(explicit || ctx.project?.allowAll) : (kind === "edit" || kind === "delete") && !auto;
  if (!need) return true;
  const waitSec = isInstall || local ? 0 : Math.max(0, ctx.settings.editApprovalTimeoutSec ?? 0);
  ctx.sink.emit({ t: "tool_up", id: toolId, patch: { status: "pending", meta: { approval: { kind, title, diff: diff?.slice(0, 8000), autoInSec: waitSec }, local: !!local } } });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = new Promise<{ allow: boolean; always?: boolean; auto?: boolean }>((res) => {
    ctx.run.approvals.set(toolId, res);
    if (waitSec > 0) {
      timer = setTimeout(() => {
        if (ctx.run.approvals.delete(toolId)) res({ allow: true, auto: true });
      }, waitSec * 1000);
    }
  });
  const r = await answer;
  if (timer) clearTimeout(timer);
  ctx.run.approvals.delete(toolId);
  if (ctx.signal.aborted) throw new Error("aborted");
  ctx.sink.emit({ t: "tool_up", id: toolId, patch: { status: "running", meta: { approval: null } } });
  if (r.auto) {
    ctx.sink.emit({ t: "status", text: `No answer within ${waitSec}s — auto-approved “${title}”. Lower the timeout in Settings to be asked every time.` });
    log("info", "agent", `Edit auto-approved after ${waitSec}s: ${title}`);
  }
  if (r.allow && r.always) ctx.allowAll = true;
  return r.allow;
}

const need = (a: Record<string, string>, k: string) => {
  if (!a[k]) throw new Error(`Missing required parameter <${k}>`);
  return a[k];
};

async function execTool(ctx: Ctx, call: ParsedTool, id: string): Promise<{ output: string; summary?: string; error?: boolean }> {
  const a = call.args;
  const sink = ctx.sink;
  const up = (patch: Record<string, unknown>, append?: string) => sink.emit({ t: "tool_up", id, patch, append });
  const P = ctx.project;
  const needProject = () => {
    if (!P) throw new Error("No workspace project is available for this chat.");
    return P;
  };
  switch (call.name) {
    case "list_files": {
      const p = needProject();
      const rel = a.path || ".";
      if (a.recursive === "true") {
        const files = await ws.walk(p, rel, { maxFiles: 400, maxDepth: 6 });
        return { output: files.join("\n") || "(empty)", summary: `${files.length} files` };
      }
      const e = await ws.listDir(p, rel);
      return { output: e.map((x) => (x.dir ? x.name + "/" : `${x.name} (${x.size}b)`)).join("\n") || "(empty directory)", summary: `${e.length} entries` };
    }
    case "read_file": {
      const p = needProject();
      const r = await ws.readText(p, need(a, "path"), 3_000_000);
      if (r.binary) return { output: `Binary file (${r.size} bytes) — cannot display.` };
      const lines = r.content.split("\n");
      const s = Math.max(1, parseInt(a.start_line) || 1);
      const e = Math.min(lines.length, parseInt(a.end_line) || lines.length);
      let out = lines.slice(s - 1, e).join("\n");
      let note = "";
      if (out.length > 40000) {
        out = out.slice(0, 40000);
        note = `\n…[truncated at 40000 chars; file has ${lines.length} lines — use start_line/end_line to read more]`;
      }
      return { output: out + note, summary: `${lines.length} lines` };
    }
    case "write_file": {
      const p = needProject();
      const path = need(a, "path");
      const content = a.content ?? "";
      const existing = await ws.exists(p, path);
      if (existing) {
        const old = await ws.readText(p, path, 2_000_000);
        if (!(await approval(ctx, id, "edit", `Overwrite ${path}`, ws.miniDiff(old.content, content)))) return { output: "User denied this change. Ask what they want instead.", error: true, summary: "denied" };
      } else if (!(await approval(ctx, id, "write-new", `Create ${path}`, `+ ${content.split("\n").slice(0, 40).join("\n+ ")}`))) return { output: "User denied creating this file.", error: true, summary: "denied" };
      await ws.writeText(p, path, content);
      sink.emit({ t: "fs", path });
      /* The file is read back and compared with what the model wanted to
         write. If the provider cut the content off, the difference is
         reported — a half file would be worse than no file. */
      const back = await ws.readText(p, path, 5_000_000).catch(() => null);
      if (!back || back.content !== content) {
        const got = back ? back.content.length : 0;
        sink.emit({ t: "fs", path });
        return { output: `The file ${path} was written but does not match what was sent (${got} of ${content.length} bytes were stored). The provider cut the content off. Write the file again, in smaller parts if it is very long.`, error: true, summary: "Written incomplete" };
      }
      const n = content.split("\n").length;
      return { output: `${existing ? "Updated" : "Created"} ${path} (${n} lines, ${content.length} bytes). The file was read back and matches.`, summary: `${existing ? "Updated" : "Created"} · ${n} lines` };
    }
    case "apply_patch": {
      const p = needProject();
      const path = need(a, "path");
      if (!(await ws.exists(p, path))) return { output: `File not found: ${path}. Use write_file to create it.`, error: true };
      const old = await ws.readText(p, path, 3_000_000);
      const r = ws.applyDiff(old.content, need(a, "diff"));
      if (r.errors.length && !r.applied) return { output: r.errors.join("\n"), error: true, summary: "no match" };
      if (!(await approval(ctx, id, "edit", `Patch ${path}`, ws.miniDiff(old.content, r.content)))) return { output: "User denied this patch. Ask what they want instead.", error: true, summary: "denied" };
      await ws.writeText(p, path, r.content);
      sink.emit({ t: "fs", path });
      return { output: `Patched ${path}: ${r.applied} block(s) applied.${r.errors.length ? "\nWarnings:\n" + r.errors.join("\n") : ""}`, summary: `${r.applied} block(s) applied`, error: false };
    }
    case "delete_path": {
      const p = needProject();
      const path = need(a, "path");
      if (!(await approval(ctx, id, "delete", `Delete ${path}`))) return { output: "User denied deletion.", error: true, summary: "denied" };
      await ws.removePath(p, path);
      sink.emit({ t: "fs", path });
      return { output: `Deleted ${path}`, summary: "Deleted" };
    }
    case "move_path": {
      const p = needProject();
      if (!(await approval(ctx, id, "write-new", `Move ${a.from} → ${a.to}`))) return { output: "User denied.", error: true, summary: "denied" };
      await ws.movePath(p, need(a, "from"), need(a, "to"));
      sink.emit({ t: "fs" });
      return { output: `Moved ${a.from} → ${a.to}`, summary: "Moved" };
    }
    case "search_files": {
      const p = needProject();
      const r = await ws.grep(p, need(a, "pattern"), a.path || "", a.include || "");
      return { output: r.join("\n") || "No matches.", summary: `${r.length} matches` };
    }
    case "run_command": {
      const p = needProject();
      const cmd = need(a, "command");
      if (ws.isDangerous(cmd)) return { output: "Refused: this command looks destructive for the host system.", error: true, summary: "refused" };
      const install = ws.isInstallCommand(cmd);
      const local = p.kind === "local";
      // Installs and anything touching a local folder always need the user's decision.
      if (!(await approval(ctx, id, install ? "install" : "command", install ? `Install packages: ${cmd}` : `Run: ${cmd}`, cmd))) {
        return {
          output: install
            ? "The user denied this package installation. Do NOT retry it. Continue the task without installing: hand-write the code, avoid the dependency, or explain exactly what the user must install themselves."
            : "User denied running this command.",
          error: true,
          summary: "denied",
        };
      }
      void local;
      let last = 0;
      let buffer = "";
      const flushOut = () => {
        if (buffer) {
          sink.emit({ t: "tool_up", id, patch: {}, append: buffer });
          buffer = "";
        }
      };
      const r = await ws.runCommand(p, cmd, {
        cwd: a.cwd,
        timeoutSec: Math.min(7200, parseInt(a.timeout) || 1800),
        background: a.background === "true",
        signal: ctx.signal,
        onData: (s) => {
          buffer += s;
          if (Date.now() - last > 350) {
            last = Date.now();
            flushOut();
          }
        },
      });
      flushOut();
      sink.emit({ t: "fs" });
      const tail = trunc(r.output.replace(/\x1b\[[0-9;]*m/g, ""), 12000);
      if (r.stillRunning) return { output: `Process started in background (pid ${r.pid}).${r.ports.length ? ` Detected port(s): ${r.ports.join(", ")} — visible in the Preview tab.` : ""}\n--- output so far ---\n${tail}`, summary: `Running · pid ${r.pid}${r.ports[0] ? ` · :${r.ports[0]}` : ""}` };
      if (r.timedOut) return { output: `Command timed out.\n${tail}`, error: true, summary: "timed out" };
      return { output: `${tail}\n[exit code ${r.code}]`, error: r.code !== 0, summary: r.code === 0 ? "Exit 0" : `Exit ${r.code}` };
    }
    case "stop_process": {
      const p = needProject();
      const ok = ws.killProc(p.id, parseInt(need(a, "pid")));
      return { output: ok ? "Process signalled." : "No such process.", summary: ok ? "Stopped" : "Not found" };
    }
    case "web_search": {
      const r = await webSearch(need(a, "query"));
      return { output: r.hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`).join("\n") || "No results. " + (r.error || ""), summary: `${r.hits.length} results · ${r.engine}` };
    }
    case "fetch_url": {
      const t = await fetchUrlText(need(a, "url"), 24000);
      return { output: t, summary: `${t.length} chars` };
    }
    case "update_plan": {
      const items = parsePlan(need(a, "items"));
      if (!items.length) return { output: "No plan items parsed. Write one item per line — '- [ ] text', '- text' or '1. text' all work.", error: true };
      ctx.plan = items;
      sink.emit({ t: "plan", items });
      const d = items.filter((i) => i.status === "done").length;
      return { output: `Plan updated: ${d}/${items.length} done.`, summary: `${d}/${items.length} done` };
    }
    case "load_skill": {
      const s = ctx.allSkills.find((x) => x.name === need(a, "name").replace(/^\//, ""));
      if (!s) return { output: `Unknown skill. Available: ${ctx.allSkills.map((x) => x.name).join(", ")}`, error: true };
      return { output: s.instructions, summary: `Loaded /${s.name}` };
    }
    case "spawn_subagent": {
      const role = ROLE_TOOLS[a.role] ? a.role : "explore";
      const rep = await runSubAgent(ctx, role, need(a, "task"), id);
      return { output: rep, summary: `${role} finished` };
    }
    case "mcp_call": {
      let args: Record<string, unknown> = {};
      try {
        args = a.args ? JSON.parse(a.args) : {};
      } catch {
        return { output: "args must be valid JSON", error: true };
      }
      const t = await callMcp(need(a, "server"), need(a, "tool"), args, { projectId: ctx.project?.id });
      return { output: trunc(t, 20000), summary: `${a.server}::${a.tool}` };
    }
    case "create_archive": {
      const p = needProject();
      const paths = (a.paths || ".").split("\n").map((s) => s.trim()).filter(Boolean);
      const r = await ws.createArchive(p, paths, a.name || "archive");
      sink.emit({ t: "file", part: { type: "file", path: r.rel, name: r.rel.split("/").pop()!, size: r.size, projectId: p.id } });
      sink.emit({ t: "fs", path: r.rel });
      return { output: `Created ${r.rel} (${r.entries} entries, ${Math.round(r.size / 1024)} KB). The user can download it from the chat.`, summary: `${r.entries} files · ${Math.round(r.size / 1024)} KB` };
    }
    case "extract_archive": {
      const p = needProject();
      const files = await ws.extractArchive(p, need(a, "path"), a.dest || ".");
      sink.emit({ t: "fs" });
      return { output: `Extracted ${files.length} files:\n${files.slice(0, 80).join("\n")}`, summary: `${files.length} files` };
    }
    case "publish_site": {
      const p = needProject();
      const url = await ws.publishDir(p, a.dir || ".", ws.slugify(p.name));
      return { output: `Published → ${url} (relative to this app's origin).`, summary: url };
    }
    default:
      return { output: `Unknown tool '${call.name}'. Available: ${ALL_TOOLS.join(", ")}`, error: true };
  }
}

async function runSubAgent(ctx: Ctx, role: string, task: string, parentId: string): Promise<string> {
  if (ctx.depth >= 2) return "Sub-agents cannot spawn further sub-agents at this depth.";
  const tools = ROLE_TOOLS[role];
  const sub: Ctx = { ...ctx, depth: ctx.depth + 1, plan: [] };
  const log2 = (s: string) => ctx.sink.emit({ t: "tool_up", id: parentId, patch: {}, append: s + "\n" });
  const system = `${baseSystem({ ...sub, activeSkills: [] }, "agent", tools)}\n\n# SUB-AGENT (${role})\nYou are a focused sub-agent. Complete ONLY the task below with the available tools, then reply with a concise but complete REPORT (findings, file paths, results). Do not ask questions.`;
  let msgs: LlmMsg[] = [{ role: "user", content: task }];
  const quietSink: Sink = { text() {}, think() {}, emit: (ev) => { if (ev.t === "tool_up" || ev.t === "fs") ctx.sink.emit(ev); }, flush() {} };
  sub.sink = quietSink;
  let last = "";
  for (let i = 0; i < 40; i++) {
    msgs = await maybeCompact(sub, system, msgs);
    const turn = await llmTurn(sub, system, msgs, { tools: true, native: true, toolNames: tools, sink: quietSink, quiet: true });
    last = turn.text.trim() || last;
    if (turn.native?.length) {
      const calls = turn.native;
      const outs: { id: string; name: string; output: string }[] = [];
      for (const call of calls) {
        log2(`→ ${call.name} ${(call.args.path || call.args.command || call.args.query || call.args.url || "").slice(0, 100)}`);
        if (call.truncated) {
          outs.push({ id: call.id, name: call.name, output: "The call was cut off by the provider and was not carried out. Send it again, complete." });
          continue;
        }
        if (!tools.includes(call.name)) {
          outs.push({ id: call.id, name: call.name, output: `Tool not permitted for role ${role}. Allowed: ${tools.join(", ")}` });
          continue;
        }
        let res;
        try {
          res = await execTool(sub, { name: call.name, args: call.args, complete: true }, parentId);
        } catch (e) {
          res = { output: "Error: " + errMsg(e), error: true };
        }
        outs.push({ id: call.id, name: call.name, output: res.output });
      }
      msgs.push({ role: "assistant", content: turn.text || "", tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) });
      for (const o of outs) msgs.push({ role: "tool", tool_call_id: o.id, name: o.name, content: trunc(o.output, 8000) });
      continue;
    }
    if (!turn.tool) break;
    log2(`→ ${turn.tool.name} ${(turn.tool.args.path || turn.tool.args.command || turn.tool.args.query || turn.tool.args.url || "").slice(0, 100)}`);
    if (!tools.includes(turn.tool.name)) {
      msgs.push({ role: "assistant", content: turn.full }, { role: "user", content: `<tool_result name="${turn.tool.name}">Tool not permitted for role ${role}. Allowed: ${tools.join(", ")}</tool_result>` });
      continue;
    }
    let res;
    try {
      res = await execTool(sub, turn.tool, parentId);
    } catch (e) {
      res = { output: "Error: " + errMsg(e), error: true };
    }
    msgs.push({ role: "assistant", content: turn.full }, { role: "user", content: `<tool_result name="${turn.tool.name}">\n${trunc(res.output, 8000)}\n</tool_result>` });
  }
  return trunc(last || "(sub-agent produced no report)", 9000);
}

/* ───────────── Main execution ───────────── */
async function webContext(ctx: Ctx, query: string): Promise<string> {
  const id = store.uid("t_");
  ctx.sink.emit({ t: "tool", part: { type: "tool", id, name: "web_search", args: { query }, status: "running" } });
  const t0 = Date.now();
  try {
    const r = await webSearch(query, 6);
    let ctxText = r.hits.map((h, i) => `[${i + 1}] ${h.title} — ${h.url}\n${h.snippet}`).join("\n\n");
    const pages: string[] = [];
    for (const h of r.hits.slice(0, 2)) {
      try {
        pages.push(`--- ${h.url} ---\n${(await fetchUrlText(h.url, 3500)).slice(0, 3500)}`);
      } catch {
        /* skip */
      }
    }
    ctxText += "\n\n" + pages.join("\n\n");
    ctx.sink.emit({ t: "tool_up", id, patch: { status: "done", output: r.hits.map((h, i) => `${i + 1}. ${h.title}\n${h.url}`).join("\n") || "No results", summary: `${r.hits.length} results · ${r.engine}`, ms: Date.now() - t0 } });
    return r.hits.length ? `\n\n[WEB SEARCH RESULTS for "${query}" — use them, cite sources as [n] with URLs]\n${ctxText}` : "";
  } catch (e) {
    ctx.sink.emit({ t: "tool_up", id, patch: { status: "error", output: errMsg(e), ms: Date.now() - t0 } });
    return "";
  }
}

async function agentMain(ctx: Ctx) {
  const { flags, chat, sink } = ctx;
  const agent = !!flags.agent;
  const lastIdx = chat.messages.length - 1; // assistant placeholder index
  const lastUser = chat.messages[lastIdx - 1];
  const userText = lastUser.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
  if (agent || lastUser.attachments?.length) {
    try {
      ctx.project = await ws.ensureChatProject(chat);
    } catch (e) {
      // No workspace (cloud deployment): the agent keeps working with the tools
      // that do not need files on disk.
      log("warn", "runner", "No workspace available — running without file and terminal tools", errMsg(e));
    }
  }
  if (ctx.project) ctx.run.projectId = ctx.project.id;
  if (ctx.project) sink.emit({ t: "fs" });
  if (agent) {
    sink.emit({ t: "status", text: "Connecting MCP servers…" });
    ctx.mcpText = await Promise.race([mcpCatalogText(!ctx.nativeTools), sleep(45000).then(() => "")]).catch(() => "");
  }
  const tools = agent ? ALL_TOOLS.filter((t) => ctx.project || !WORKSPACE_TOOLS.has(t)) : [];
  const noWorkspace = agent && !ctx.project ? "\n\n# NO WORKSPACE\nThis deployment has no local file system, so you cannot read or write files and cannot run commands. Say so plainly when a task needs them, and complete everything else with the tools you have." : "";
  const cloudWorkspace = agent && ctx.project?.kind === "cloud" && !ctx.project.bridge
    ? "\n\n# CLOUD WORKSPACE\nThe files of this workspace live in the cloud (the media store), and every command runs in a short-lived container: the folder is filled before the command and written back after it. Installed packages (node_modules) do NOT survive — do not install dependencies or start long-running servers here; they will fail. Write the code and the setup files, and tell the user that the local connector (Settings → Local connector) is needed to install packages and to run the project on their own computer."
    : "";
  // The prompt is built again on every iteration: when a provider refuses the
  // native tool calls, the run switches to the XML protocol of Lumivane.
  const makeSystem = () => baseSystem(ctx, agent ? "agent" : "chat", tools) + noWorkspace + cloudWorkspace;
  let msgs = await buildHistory(ctx, lastIdx, agent);
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") msgs.push({ role: "user", content: "Continue." });
  if (flags.web && !agent && ctx.settings.searchEnabled) {
    const extra = await webContext(ctx, userText.replace(/^\/\S+\s*/, "").slice(0, 300) || userText);
    if (extra) {
      const m = msgs[msgs.length - 1];
      if (typeof m.content === "string") m.content += extra;
      else m.content.push({ type: "text", text: extra });
    }
  }
  const maxIter = ctx.settings.maxIterations;
  let nudges = 0;
  // A model can fall into a loop: it calls the same tool again and again (for
  // example update_plan with the same list) or it cycles through three tools
  // for ever. The last calls are watched: when the same call appears again and
  // again, the model is told to go on instead of burning the whole budget.
  const recent: string[] = [];
  const recentNames: string[] = [];
  let toolCalls = 0;
  let capped = false;
  let stuckHits = 0;
  /* Enough calls for a long task (a whole project), but a hard stop for a
     model that only calls tools without ever finishing. */
  const MAX_TOOL_CALLS = 150;
  const repeatKey = (name: string, args: Record<string, string>) => `${name}:${JSON.stringify(args).slice(0, 400)}`;
  const tooOften = (name: string, args: Record<string, string>) => {
    const key = repeatKey(name, args);
    recent.push(key);
    if (recent.length > 12) recent.shift();
    recentNames.push(name);
    if (recentNames.length > 20) recentNames.shift();
    if (recent.length < 6) return false;
    // the very same call three times in a row of calls
    if (recent.filter((k) => k === key).length >= 3) return true;
    /* One tool takes over the whole run — but only when it is called with
       nearly the same arguments again and again. A real project needs many
       write_file calls with different files: that is work, not a loop. */
    if (recentNames.length >= 20 && recentNames.filter((n) => n === name).length >= 14) {
      const variants = new Set(recent.filter((k) => k.startsWith(name + ":"))).size;
      if (variants <= 3) return true;
    }
    return false;
  };
  for (let iter = 0; iter < maxIter; iter++) {
    if (ctx.signal.aborted) throw new Error("aborted");
    const system = makeSystem();
    // For debugging: LUMIVANE_DEBUG_PROMPT=1 writes the system prompt of every
    // turn into the log panel.
    if (process.env.LUMIVANE_DEBUG_PROMPT) log("info", "runner", `System prompt (${system.length} chars)`, system);
    msgs = await maybeCompact(ctx, system, msgs);
    let turn: Turn;
    try {
      turn = await llmTurn(ctx, system, msgs, {
        tools: agent,
        native: agent,
        toolNames: tools,
        sink,
        onToolOpen: (name) => {
          const id = store.uid("t_");
          sink.emit({ t: "tool", part: { type: "tool", id, name, args: {}, status: "running" } });
          return id;
        },
        onToolProgress: (id, chars, tail) => sink.emit({ t: "tool_up", id, patch: { meta: { streamed: chars, tail } } }),
      });
    } catch (e) {
      if (ctx.signal.aborted) throw e;
      /* The provider failed AFTER the answer was given or after files were
         written (a gateway error, for example). The work that was done stays
         and the run ends with a short note — a long error page on top of a
         finished answer helps nobody. */
      const worked = msgs.some((m) => m.role === "assistant" && (typeof m.content === "string" ? m.content.trim().length > 0 : true));
      if (!worked) throw e;
      const reason = errMsg(e).split(String.fromCharCode(10))[0].slice(0, 300);
      log("warn", "agent", "The provider failed after the work was done", reason);
      sink.emit({ t: "status", text: `The provider failed on the next step: ${reason}` });
      sink.emit({ t: "text", d: "\n\n_The provider failed on the next step (" + reason + "). Everything that was done before is saved._" });
      break;
    }
    /* ── native tool calls (the provider sent real tool_calls) ── */
    if (turn.native?.length) {
      const calls = turn.native;
      /* A call whose arguments the provider cut off is not carried out — the
         model has to send it again, complete. A half file would be worse than
         no file. */
      const cutCalls = calls.filter((c) => c.truncated);
      if (cutCalls.length && agent && iter < maxIter - 1) {
        sink.emit({ t: "status", text: `The answer of the model was cut off in the middle of ${cutCalls[0].name} — it was not carried out. The model is asked to send it again.` });
        msgs.push({ role: "assistant", content: turn.text || "…" }, { role: "user", content: `Your ${cutCalls[0].name} call was cut off in the middle — the arguments were not complete, so the call was NOT carried out. Send the complete call again. If the content is very long, split it into several smaller calls.` });
        continue;
      }
      // The same call again and again means the model is stuck — it is told to
      // go on instead of burning the whole budget.
      let stuck = false;
      for (const c of calls) {
        if (tooOften(c.name, c.args as Record<string, string>)) stuck = true;
      }
      toolCalls += calls.length;
      if (toolCalls > MAX_TOOL_CALLS) {
        capped = true;
        sink.emit({ t: "status", text: `The agent used ${MAX_TOOL_CALLS} tool calls — the summary follows.` });
        msgs.push({ role: "user", content: `You have used ${MAX_TOOL_CALLS} tool calls in this run, which is the limit. Give the final summary of what is done and what is left. Do not call any further tool.` });
        break;
      }
      if (stuck) {
        stuckHits++;
        if (stuckHits >= 2) {
          // The model ignores the hint — the run ends with a summary.
          capped = true;
          sink.emit({ t: "status", text: "The same call was repeated again and again — the run ends with a summary." });
          msgs.push({ role: "user", content: `You called ${calls[0].name} again and again with the same result and nothing changed. Do not call any tool any more: give the final summary of what is done.` });
          break;
        }
        sink.emit({ t: "status", text: "The same call was repeated — continuing with the next step." });
        msgs.push({ role: "user", content: `You called ${calls[0].name} again and again with the same result and nothing changed. Stop repeating it: continue with the next step of the task, use another tool, or give the final summary.` });
        continue;
      }
      const results: { id: string; name: string; output: string }[] = [];
      for (const call of calls) {
        const id = store.uid("t_");
        sink.emit({ t: "tool", part: { type: "tool", id, name: call.name, args: call.args, status: "running" } });
        sink.emit({ t: "tool_up", id, patch: { args: call.args, meta: { native: true, callId: call.id, tail: null, streamed: null } } });
        const t0 = Date.now();
        let res: { output: string; summary?: string; error?: boolean };
        try {
          res = await execTool(ctx, { name: call.name, args: call.args, complete: true }, id);
        } catch (e) {
          if (ctx.signal.aborted) throw e;
          res = { output: "Error: " + errMsg(e), error: true, summary: errMsg(e).slice(0, 80) };
          log("warn", "agent", `Tool ${call.name} failed`, errMsg(e));
        }
        const denied = res.summary === "denied";
        sink.emit({ t: "tool_up", id, patch: { status: denied ? "denied" : res.error ? "error" : "done", summary: res.summary, ms: Date.now() - t0, ...(call.name === "run_command" ? {} : { output: trunc(res.output, 30000) }) } });
        if (call.name === "run_command" && res.output) sink.emit({ t: "tool_up", id, patch: { output: trunc(res.output.replace(/\x1b\[[0-9;]*m/g, ""), 30000) } });
        results.push({ id: call.id, name: call.name, output: res.output });
      }
      msgs.push({
        role: "assistant",
        content: turn.text || "",
        tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })),
      });
      for (const r of results) msgs.push({ role: "tool", tool_call_id: r.id, name: r.name, content: trunc(r.output, 12000) });
      continue;
    }
    if (!turn.tool) {
      if (turn.toolId) sink.emit({ t: "tool_up", id: turn.toolId, patch: { status: "error", output: "The tool call was cut off and never closed." } });
      /* The provider cut the response in the middle of a tool call (a long
         file, for example). The call is NOT carried out — a half file would
         be worse than no file. The model has to send it again. */
      if (agent && turn.truncated && iter < maxIter - 1) {
        sink.emit({ t: "status", text: `The answer of the model was cut off in the middle of ${turn.truncated} — it was not carried out. The model is asked to send it again.` });
        msgs.push({
          role: "assistant",
          content: turn.full || "…",
        }, { role: "user", content: `Your ${turn.truncated} call was cut off in the middle — the response ended before it was complete, so it was NOT carried out. Send the complete call again. If the content is very long, split it into several smaller calls (write the file in parts).` });
        continue;
      }
      if (agent && turn.unclosed && iter < maxIter - 1) {
        msgs.push({ role: "assistant", content: turn.full }, { role: "user", content: "Your last tool call was incomplete (missing </tool>). Re-send the complete tool call, splitting very large files into smaller ones if needed." });
        continue;
      }
      const pending = ctx.plan.filter((p) => p.status !== "done");
      if (agent && pending.length && nudges < 5 && iter < maxIter - 1) {
        nudges++;
        sink.emit({ t: "status", text: `Plan still has ${pending.length} unfinished item(s) — continuing…` });
        msgs.push({ role: "assistant", content: turn.full || "…" }, { role: "user", content: `The plan still has unfinished items:\n${pending.map((p) => `- ${p.text}`).join("\n")}\nContinue working through them with tools (update_plan as you go). If an item is truly impossible, mark it done with an explanation, then give your final summary.` });
        continue;
      }
      if (!agent) await autosaveBlocks(ctx, turn.text);
      break;
    }
    const tc = turn.tool;
    toolCalls++;
    if (toolCalls > MAX_TOOL_CALLS) {
      capped = true;
      if (turn.toolId) sink.emit({ t: "tool_up", id: turn.toolId, patch: { status: "error", output: "The limit of tool calls was reached — the call was not carried out." } });
      sink.emit({ t: "status", text: `The agent used ${MAX_TOOL_CALLS} tool calls — the summary follows.` });
      msgs.push({ role: "user", content: `You have used ${MAX_TOOL_CALLS} tool calls in this run, which is the limit. Give the final summary of what is done and what is left. Do not call any further tool.` });
      break;
    }
    if (tooOften(tc.name, tc.args)) {
      stuckHits++;
      if (turn.toolId) sink.emit({ t: "tool_up", id: turn.toolId, patch: { status: "error", output: "The call was repeated again and again — it was not carried out." } });
      if (stuckHits >= 2) {
        // The model ignores the hint — the run ends with a summary.
        capped = true;
        sink.emit({ t: "status", text: "The same call was repeated again and again — the run ends with a summary." });
        msgs.push({ role: "assistant", content: turn.full || "…" }, { role: "user", content: `You called ${tc.name} with exactly the same arguments several times in a row and nothing changed. Do not call any tool any more: give the final summary of what is done.` });
        break;
      }
      sink.emit({ t: "status", text: "The same call was repeated — continuing with the next step." });
      msgs.push({ role: "assistant", content: turn.full || "…" }, { role: "user", content: `You called ${tc.name} with exactly the same arguments several times in a row and nothing changed. Stop repeating it: continue with the next step of the task, use another tool, or give the final summary.` });
      continue;
    }
    const id = turn.toolId || store.uid("t_");
    if (!turn.toolId) sink.emit({ t: "tool", part: { type: "tool", id, name: tc.name, args: {}, status: "running" } });
    const display: Record<string, string> = {};
    for (const [k, v] of Object.entries(tc.args)) display[k] = v.length > 150000 ? v.slice(0, 150000) : v;
    sink.emit({ t: "tool_up", id, patch: { args: display, meta: { tail: null, streamed: null } } });
    const t0 = Date.now();
    let res: { output: string; summary?: string; error?: boolean };
    try {
      res = await execTool(ctx, tc, id);
    } catch (e) {
      if (ctx.signal.aborted) throw e;
      res = { output: "Error: " + errMsg(e), error: true, summary: errMsg(e).slice(0, 80) };
      log("warn", "agent", `Tool ${tc.name} failed`, errMsg(e));
    }
    const denied = res.summary === "denied";
    sink.emit({ t: "tool_up", id, patch: { status: denied ? "denied" : res.error ? "error" : "done", summary: res.summary, ms: Date.now() - t0, ...(tc.name === "run_command" ? {} : { output: trunc(res.output, 30000) }) } });
    if (tc.name === "run_command" && res.output) sink.emit({ t: "tool_up", id, patch: { output: trunc(res.output.replace(/\x1b\[[0-9;]*m/g, ""), 30000) } });
    msgs.push({ role: "assistant", content: turn.full }, { role: "user", content: `<tool_result name="${tc.name}">\n${trunc(res.output, 12000)}\n</tool_result>` });
  }
  /* The tool limit was reached — the model gets one last turn for the
     summary, without any tool. */
  if (capped) {
    try {
      const turn = await llmTurn(ctx, makeSystem(), msgs, { tools: false, sink });
      if (turn.text) sink.emit({ t: "text", d: turn.text });
    } catch (e) {
      log("warn", "agent", "The final summary failed", errMsg(e));
      sink.emit({ t: "text", d: "The tool limit of this run was reached. Everything that was done before is saved." });
    }
}
  }

async function autosaveBlocks(ctx: Ctx, text: string) {
  const blocks = extractBlocks(text).filter((b) => b.filename);
  if (!blocks.length) return;
  const project = ctx.project || (await ws.ensureChatProject(ctx.chat));
  ctx.project = project;
  ctx.run.projectId = project.id;
  for (const b of blocks) {
    const id = store.uid("t_");
    const path = b.filename!;
    const exists = await ws.exists(project, path);
    ctx.sink.emit({ t: "tool", part: { type: "tool", id, name: "save_code_block", args: { path }, status: "running" } });
    try {
      if (exists) {
        const old = (await ws.readText(project, path, 2_000_000)).content;
        if (old === b.code) {
          ctx.sink.emit({ t: "tool_up", id, patch: { status: "done", summary: "Already up to date" } });
          continue;
        }
        if (!(await approval(ctx, id, "edit", `Apply updated code to ${path}`, ws.miniDiff(old, b.code)))) {
          ctx.sink.emit({ t: "tool_up", id, patch: { status: "denied", summary: "Not applied" } });
          continue;
        }
      }
      await ws.writeText(project, path, b.code + "\n");
      ctx.sink.emit({ t: "fs", path });
      ctx.sink.emit({ t: "tool_up", id, patch: { status: "done", summary: exists ? "Updated in workspace" : "Saved to workspace" } });
    } catch (e) {
      ctx.sink.emit({ t: "tool_up", id, patch: { status: "error", output: errMsg(e) } });
    }
  }
}

/* ───────────── Start ───────────── */
export interface StartOpts {
  chatId: string;
  user?: { text: string; attachments?: Att[] };
  ref?: string;
  flags: Flags;
  /** Continue an interrupted answer instead of asking something new. */
  resume?: boolean;
}

export async function startRun(opts: StartOpts): Promise<Run> {
  const chat = await store.get<Chat>("chats", opts.chatId);
  if (!chat) throw new Error("Chat not found");
  const existing = activeRunForChat(chat.id);
  if (existing) throw new Error("A run is already active for this chat. Stop it first.");
  const settings = await store.getSettings();
  const skills = await listSkills();
  let activeNames = new Set(chat.activeSkills || []);
  if (opts.resume) {
    // The continuation of an interrupted answer: the model keeps writing where
    // it stopped. The message it gets is not shown in the conversation.
    chat.messages.push({
      id: store.uid("m_"),
      role: "user",
      parts: [{ type: "text", text: "Continue exactly from where your previous answer stopped. Do not repeat what was already written, do not restart, and do not apologise — just continue." }],
      createdAt: Date.now(),
      flags: opts.flags,
      hidden: true,
    });
  }
  if (opts.user) {
    const text = opts.user.text;
    const sm = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
    let skillName: string | undefined;
    if (sm && skills.some((s) => s.name === sm[1].toLowerCase())) {
      skillName = sm[1].toLowerCase();
      if ((sm[2] || "").trim().toLowerCase() === "off" || (sm[2] || "").trim().toLowerCase() === "stop") activeNames.delete(skillName);
      else if (skills.find((s) => s.name === skillName)?.category === "Style") activeNames.add(skillName);
    }
    chat.messages.push({ id: store.uid("m_"), role: "user", parts: [{ type: "text", text }], attachments: opts.user.attachments, createdAt: Date.now(), flags: opts.flags, skill: skillName });
    if (skillName) {
      chat.activeSkills = [...activeNames];
    }
    if (chat.title === "New chat") chat.title = text.replace(/^\/\S+\s*/, "").replace(/\s+/g, " ").trim().slice(0, 52) || "New chat";
  }
  const lastUser = chat.messages[chat.messages.length - 1];
  if (!lastUser || lastUser.role !== "user") throw new Error("Nothing to respond to");
  const ref = opts.ref || settings.lastRef || settings.defaultRef || "auto";
  if (opts.ref && opts.ref !== settings.lastRef) await store.saveSettings({ lastRef: opts.ref });
  const msg: Msg = { id: store.uid("m_"), role: "assistant", parts: [], createdAt: Date.now(), status: "streaming", flags: opts.flags, model: { ref } };
  const run: Run = { id: store.uid("run_"), chatId: chat.id, chat, status: "running", events: [], listeners: new Set(), ac: new AbortController(), approvals: new Map(), msg, startedAt: Date.now(), lastPersist: 0, projectId: chat.projectId };
  msg.runId = run.id;
  chat.messages.push(msg);
  chat.updatedAt = Date.now();
  await store.put("chats", chat.id, chat);
  runs.set(run.id, run);
  void execute(run, settings, skills, ref, opts.flags, activeNames, lastUser.skill);
  return run;
}

async function execute(run: Run, settings: Settings, skills: Skill[], ref: string, flags: Flags, active: Set<string>, invoked?: string) {
  const sink = mkSink(run);
  const activeSkills = skills.filter((s) => s.enabled && (active.has(s.name) || s.name === invoked));
  let first = null as Awaited<ReturnType<typeof resolveRef>>[number] | null;
  try {
    first = (await resolveRef(ref, "chat", true))[0] || null;
  } catch {
    /* handled later */
  }
  const ctx: Ctx = {
    run, chat: run.chat, settings, ref, flags, sink, allowAll: false, depth: 0, allSkills: skills, activeSkills, mcpText: "", plan: [], signal: run.ac.signal,
    vision: first ? first.m.vision !== false : true,
    // Native tool calling is only used when the model proved that it can call
    // tools that way (the capability test). Every other model uses the XML
    // protocol of Lumivane, which works everywhere.
    nativeTools: !!first?.m.tested?.tools,
    ctxWindow: first?.m.contextWindow || settings.contextWindow,
    compactSlack: 1,
  };
  let status: "done" | "error" | "stopped" = "done";
  let error: string | undefined;
  try {
    log("info", "runner", `Run started (${flags.agent ? "agent" : "chat"}) · ${ref}`);
    await agentMain(ctx);
  } catch (e) {
    sink.flush();
    if (run.ac.signal.aborted) status = "stopped";
    else {
      status = "error";
      error = errMsg(e);
      log("error", "runner", "Run failed", error);
    }
  }
  sink.flush();
  // any tool still marked running/pending → resolve
  for (const p of run.msg.parts) if (p.type === "tool" && (p.status === "running" || p.status === "pending")) sink.emit({ t: "tool_up", id: p.id, patch: { status: status === "stopped" ? "error" : "error", summary: status === "stopped" ? "Stopped" : "Interrupted", meta: { approval: null } } });
  run.status = status;
  emit(run, { t: "end", status, error, durationMs: Date.now() - run.startedAt });
  await persist(run);
  log(status === "error" ? "error" : "info", "runner", `Run ${status} in ${((Date.now() - run.startedAt) / 1000).toFixed(1)}s`);
  setTimeout(() => runs.delete(run.id), 30 * 60 * 1000);
}

#!/usr/bin/env node
/**
 * Lumivane Local Connector
 * ========================
 *
 * The cloud version of Lumivane runs in a serverless function and therefore has
 * no access to your disk. This connector runs on **your** computer, keeps a
 * connection to the instance open and executes the local operations for it:
 *
 *   • projects and the agent workspace (folders on your disk)
 *   • file browsing, reading, writing, patching and searching
 *   • shell commands (the agent, the skills and the terminal)
 *   • the processes of those commands
 *
 * Everything happens on your machine — the instance only sends the command and
 * receives the answer. Both sides need the same shared token.
 *
 *   node scripts/bridge.js --cloud https://your-instance.vercel.app --token <token>
 *
 * Without arguments the connector reads `~/.lumivane/bridge.json`:
 *
 *   { "cloud": "https://your-instance.vercel.app", "token": "…" }
 *
 * The desktop app (Lumivane.exe) starts it automatically.
 */
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, exec } = require("node:child_process");

/* ───────────── configuration ───────────── */
function readConfig() {
  const file = path.join(process.env.LUMIVANE_DATA || path.join(os.homedir(), ".lumivane"), "bridge.json");
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    /* no config file */
  }
  const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : undefined;
  };
  const cloud = arg("cloud") || process.env.LUMIVANE_BRIDGE_CLOUD || cfg.cloud;
  const token = arg("token") || process.env.LUMIVANE_BRIDGE_TOKEN || cfg.token;
  return { cloud: cloud ? String(cloud).replace(/\/+$/, "") : "", token: token || "", file };
}

/* ───────────── helpers ───────────── */
const mimeOf = (f) => {
  const e = path.extname(f).split(".").pop()?.toLowerCase() || "";
  const map = {
    html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript",
    json: "application/json", txt: "text/plain", md: "text/markdown", svg: "image/svg+xml", png: "image/png",
    jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", mp4: "video/mp4", webm: "video/webm",
    mov: "video/quicktime", mp3: "audio/mpeg", pdf: "application/pdf", zip: "application/zip", ts: "text/plain", tsx: "text/plain",
  };
  return map[e] || "application/octet-stream";
};
const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", "out", ".cache", "__pycache__", ".venv", ".turbo", "coverage"]);

function walk(dir, { maxFiles = 400, maxDepth = 6, depth = 0, out = [] } = {}) {
  if (depth > maxDepth || out.length >= maxFiles) return out;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, { maxFiles, maxDepth, depth: depth + 1, out });
    else {
      out.push(full);
      if (out.length >= maxFiles) return out;
    }
  }
  return out;
}

function shellFor() {
  if (process.platform === "win32") {
    const bash = ["C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files (x86)\\Git\\bin\\bash.exe"].find((p) => fs.existsSync(p));
    if (bash) return { file: bash, args: ["-lc"] };
    return { file: "cmd.exe", args: ["/d", "/s", "/c"] };
  }
  return { file: "/bin/sh", args: ["-lc"] };
}

function runShell(cmd, cwd, timeoutMs = 120_000) {
  return new Promise((resolve) => {
    const sh = shellFor();
    const child = spawn(sh.file, [...sh.args, cmd], {
      cwd: cwd || os.homedir(),
      env: { ...process.env, LUMIVANE_BRIDGE: "1" },
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const cap = 400_000;
    child.stdout.on("data", (d) => {
      stdout += d.toString();
      if (stdout.length > cap) stdout = stdout.slice(0, cap);
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > cap) stderr = stderr.slice(0, cap);
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* gone */
      }
      resolve({ code: -1, stdout, stderr: `${stderr}\nThe command was stopped after ${Math.round(timeoutMs / 1000)}s.` });
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(e.message || e) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/* ───────────── commands ───────────── */
const commands = {
  "machine.info": async () => ({
    name: os.hostname(),
    platform: process.platform,
    os: `${os.type()} ${os.release()}`,
    home: os.homedir(),
    workspaceRoot: path.join(os.homedir(), "lumivane-workspace"),
    node: process.version,
  }),

  "fs.browse": async ({ path: p }) => {
    const dir = String(p || os.homedir());
    const entries = fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
      const full = path.join(dir, e.name);
      let size = 0;
      let mtime = 0;
      try {
        const st = fs.statSync(full);
        size = st.size;
        mtime = st.mtimeMs;
      } catch {
        /* ignore */
      }
      return { name: e.name, path: full, type: e.isDirectory() ? "dir" : "file", size, mtime };
    });
    entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
    return { path: dir, parent: path.dirname(dir) === dir ? null : path.dirname(dir), entries };
  },

  "fs.stat": async ({ path: p }) => {
    const t = String(p || "");
    try {
      const st = fs.statSync(t);
      return { exists: true, type: st.isDirectory() ? "dir" : "file", size: st.size, mtime: st.mtimeMs };
    } catch {
      return { exists: false };
    }
  },

  "fs.read": async ({ path: p, maxBytes }) => {
    const file = String(p || "");
    const limit = Math.min(Number(maxBytes) || 3_000_000, 25_000_000);
    const st = fs.statSync(file);
    const buf = fs.readFileSync(file);
    const slice = buf.subarray(0, limit);
    return {
      size: st.size,
      truncated: buf.length > limit,
      mime: mimeOf(file),
      binary: !isProbablyText(slice),
      mtime: st.mtimeMs,
      data: slice.toString("base64"),
    };
  },

  "fs.write": async ({ path: p, data, encoding }) => {
    const file = String(p || "");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const buf = Buffer.from(String(data ?? ""), encoding === "utf8" ? "utf8" : "base64");
    fs.writeFileSync(file, buf);
    return { ok: true, size: buf.length };
  },

  "fs.mkdir": async ({ path: p }) => {
    const dir = String(p || "");
    fs.mkdirSync(dir, { recursive: true });
    return { ok: true, path: dir };
  },

  "fs.delete": async ({ path: p, recursive }) => {
    const t = String(p || "");
    if (!fs.existsSync(t)) return { ok: true, missing: true };
    const st = fs.statSync(t);
    if (st.isDirectory()) {
      if (!recursive) throw new Error("This is a folder — confirm before deleting it.");
      fs.rmSync(t, { recursive: true, force: true });
    } else fs.rmSync(t, { force: true });
    return { ok: true };
  },

  "fs.move": async ({ from, to }) => {
    fs.mkdirSync(path.dirname(String(to)), { recursive: true });
    fs.renameSync(String(from), String(to));
    return { ok: true };
  },

  "fs.walk": async ({ path: p, maxFiles, maxDepth }) => {
    const root = String(p || ".");
    const files = walk(root, { maxFiles: Number(maxFiles) || 400, maxDepth: Number(maxDepth) || 6 }).map((f) => path.relative(root, f).split(path.sep).join("/"));
    return { files };
  },

  "fs.grep": async ({ path: p, pattern, include, sub, max }) => {
    const root = String(p || ".");
    const re = new RegExp(String(pattern || ""), "i");
    const inc = include ? new RegExp(String(include), "i") : null;
    const start = sub ? path.join(root, String(sub)) : root;
    const files = walk(start, { maxFiles: 4000, maxDepth: 8 });
    const matches = [];
    const limit = Math.min(Number(max) || 400, 1000);
    for (const f of files) {
      const rel = path.relative(root, f).split(path.sep).join("/");
      if (inc && !inc.test(rel)) continue;
      let text;
      try {
        const st = fs.statSync(f);
        if (st.size > 2_000_000) continue;
        text = fs.readFileSync(f, "utf8");
      } catch {
        continue;
      }
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length && matches.length < limit; i++) {
        if (re.test(lines[i])) matches.push({ file: rel, line: i + 1, text: lines[i].slice(0, 400) });
      }
      if (matches.length >= limit) break;
    }
    return { matches };
  },

  "fs.writeText": async ({ path: p, content }) => {
    const file = String(p || "");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, String(content ?? ""), "utf8");
    return { ok: true, size: fs.statSync(file).size };
  },

  "fs.readText": async ({ path: p, maxBytes }) => {
    const file = String(p || "");
    const limit = Math.min(Number(maxBytes) || 3_000_000, 25_000_000);
    const st = fs.statSync(file);
    const buf = fs.readFileSync(file);
    const slice = buf.subarray(0, limit);
    return { content: slice.toString("utf8"), size: buf.length, truncated: buf.length > limit, binary: !isProbablyText(slice), mtime: st.mtimeMs };
  },

  "shell.exec": async ({ cmd, cwd, timeoutMs }) => runShell(String(cmd || ""), cwd ? String(cwd) : os.homedir(), Number(timeoutMs) || 120_000),

  "proc.list": async () => ({ processes: [] }),

  "mkdir.workspace": async ({ path: p }) => {
    const dir = String(p || "");
    fs.mkdirSync(dir, { recursive: true });
    return { ok: true, path: dir };
  },

  "app.detect": async ({ path: p }) => {
    // The folder that looks like the application root of the project.
    const root = path.resolve(String(p || "."));
    let dir = root;
    for (let i = 0; i < 6; i++) {
      const markers = ["package.json", "pyproject.toml", "requirements.txt", "go.mod", "Cargo.toml", "pom.xml"];
      if (markers.some((m) => fs.existsSync(path.join(dir, m)))) return { root: path.relative(root, dir).split(path.sep).join("/") };
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
    return { root: "" };
  },

  "fs.size": async ({ path: p }) => {
    let files = 0;
    let bytes = 0;
    for (const f of walk(String(p || "."), { maxFiles: 40000, maxDepth: 10 })) {
      files++;
      try {
        bytes += fs.statSync(f).size;
      } catch {
        /* gone */
      }
    }
    return { files, bytes };
  },

  "fs.artifacts": async ({ path: p, limit }) => {
    const root = String(p || ".");
    const CODE = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "vue", "svelte", "py", "rb", "go", "rs", "java", "kt", "c", "cpp", "h", "cs", "php", "sh", "bash", "zsh", "ps1", "sql", "css", "scss", "less", "html", "htm"]);
    const DOC = new Set(["md", "mdx", "txt", "rst", "adoc", "org"]);
    const DATA = new Set(["json", "yaml", "yml", "toml", "xml", "csv", "env", "ini", "lock", "svg"]);
    const IMG = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "ico"]);
    const VID = new Set(["mp4", "webm", "mov", "mkv", "avi"]);
    const cap = Math.min(Number(limit) || 300, 1000);
    const out = [];
    for (const f of walk(root, { maxFiles: 8000, maxDepth: 10 })) {
      let st;
      try {
        st = fs.statSync(f);
      } catch {
        continue;
      }
      if (st.size > 5_000_000) continue;
      const rel = path.relative(root, f).split(path.sep).join("/");
      const ext = (rel.split(".").pop() || "").toLowerCase();
      const kind = CODE.has(ext) ? "code" : DOC.has(ext) ? "doc" : IMG.has(ext) ? "image" : VID.has(ext) ? "video" : DATA.has(ext) ? "data" : "other";
      if (kind === "other" && ext !== "lock" && !rel.split("/").pop().startsWith(".")) continue;
      let lines;
      if (kind === "code" || kind === "doc") {
        try {
          if (st.size <= 400_000) lines = fs.readFileSync(f, "utf8").split("\n").length;
        } catch {
          /* binary */
        }
      }
      out.push({ path: rel, size: st.size, mtime: st.mtimeMs, ext, kind, lines });
    }
    out.sort((a, b) => b.mtime - a.mtime);
    return { artifacts: out.slice(0, cap) };
  },
};

function isProbablyText(buf) {
  const n = Math.min(buf.length, 1024);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return false;
  return true;
}

/* ───────────── the loop ───────────── */
async function api(pathname, { method = "GET", body, token } = {}) {
  const res = await fetch(`${cfg.cloud}${pathname}`, {
    method,
    headers: { "content-type": "application/json", "x-lumivane-bridge": token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 300) };
  }
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

let session = null;
let running = true;

async function register() {
  const info = await commands["machine.info"]();
  const out = await api("/api/bridge/register", {
    method: "POST",
    token: cfg.token,
    body: { name: info.name, platform: info.platform, os: info.os, workspaceRoot: info.workspaceRoot },
  });
  session = out;
  console.log(`[lumivane-bridge] connected to ${cfg.cloud} as ${info.name} (${info.platform})`);
}

async function loop() {
  while (running) {
    try {
      if (!session) await register();
      const job = await api(`/api/bridge/jobs?session=${encodeURIComponent(session.id)}`, { token: cfg.token });
      if (!job) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      const handler = commands[job.cmd];
      let result = null;
      let error = null;
      try {
        if (!handler) throw new Error(`Unknown command: ${job.cmd}`);
        result = await handler(job.args || {});
      } catch (e) {
        error = String(e?.message || e);
      }
      await api(`/api/bridge/jobs/${job.id}/result`, { method: "POST", token: cfg.token, body: { ok: !error, result, error } }).catch(() => undefined);
    } catch (e) {
      if (running) {
        console.log(`[lumivane-bridge] ${e?.message || e} — retrying in 5s`);
        session = null;
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }
}

const cfg = readConfig();
if (!cfg.cloud || !cfg.token) {
  console.error("Lumivane Local Connector\n");
  console.error("The connector needs the address of your instance and the shared token.\n");
  console.error('  node scripts/bridge.js --cloud https://your-instance.vercel.app --token <token>\n');
  console.error(`Or put them into ${cfg.file}:`);
  console.error('  { "cloud": "https://your-instance.vercel.app", "token": "…" }\n');
  process.exit(1);
}

process.on("SIGINT", () => {
  running = false;
  process.exit(0);
});
process.on("SIGTERM", () => {
  running = false;
  process.exit(0);
});

console.log(`[lumivane-bridge] starting — instance: ${cfg.cloud}`);
loop();

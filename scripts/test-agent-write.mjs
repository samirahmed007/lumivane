#!/usr/bin/env node
/**
 * The agent writes files — end to end, with a real provider.
 *
 *   node scripts/test-agent-write.mjs http://localhost:3001
 *
 * A small server stands in for a model that answers with a tool call in the
 * text protocol of Lumivane. The file it writes is an HTML page — the kind of
 * file whose tags once cut the content of the tool call off after two lines.
 *
 * Nothing of Lumivane is mocked: the app writes the file in its own
 * workspace and the test reads it back through the API.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";

const BASE = (process.argv[2] || "http://localhost:3001").replace(/\/+$/, "");

async function req(path, { method = "GET", body } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  return { status: res.status, data };
}

let pass = 0;
let fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name} ${extra}`);
  }
};

/* ───────────── the page the model writes ───────────── */
const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Snake</title>
  <style>body { margin: 0; background: #111; }</style>
</head>
<body>
  <canvas id="board" width="400" height="400"></canvas>
  <script>
    const c = document.getElementById("board");
    const ctx = c.getContext("2d");
    function draw() { ctx.fillStyle = "#0f0"; ctx.fillRect(10, 10, 20, 20); }
    draw();
  </script>
</body>
</html>`;

const TOOL_CALL = `<tool name="write_file">
<path>snake.html</path>
<content>${PAGE}
</content>
</tool>`;

let turns = 0;
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const json = (code, body) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname.endsWith("/models")) return json(200, { object: "list", data: [{ id: "writer" }] });
  if (url.pathname.endsWith("/chat/completions")) {
    turns++;
    /* the first turn: the model writes the file. the second: the summary. */
    const content = turns === 1 ? TOOL_CALL : "The file snake.html is written.";
    return json(200, { choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  }
  json(404, { error: "not found" });
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/v1`;

console.log(`\nThe agent writes files — ${BASE}\n`);

/* the provider must be reachable from the app */
let reachable = true;
const probe = await req("/providers", { method: "POST", body: { name: "Writer Probe", baseUrl: base, apiKey: "k" } });
if (!probe.data?.id) {
  console.log("  · the app did not take the provider — the test is skipped\n");
  reachable = false;
} else {
  const fetched = await req(`/providers/${probe.data.id}/fetch-models`, { method: "POST" });
  await req(`/providers/${probe.data.id}`, { method: "DELETE" });
  if (/fetch failed|network|ENOTFOUND|ECONNREFUSED|getaddrinfo/i.test(String(fetched.data?.error || ""))) {
    console.log("  · the test provider is not reachable from this instance — the test is skipped\n");
    reachable = false;
  }
}

if (reachable) {
  const provider = await req("/providers", { method: "POST", body: { name: "Writer", baseUrl: base, apiKey: "k" } });
  ok("the provider is created", !!provider.data?.id, JSON.stringify(provider.data).slice(0, 160));
  const chat = await req("/chats", { method: "POST", body: {} });
  ok("the chat is created", !!chat.data?.id, JSON.stringify(chat.data).slice(0, 160));

  if (provider.data?.id && chat.data?.id) {
    const run = await req("/runs", {
      method: "POST",
      body: { chatId: chat.data.id, text: "Write a snake game in snake.html", ref: `${provider.data.id}::writer`, flags: { agent: true } },
    });
    ok("the run starts", !!run.data?.runId, `${run.status} ${JSON.stringify(run.data).slice(0, 160)}`);

    if (run.data?.runId) {
      const events = [];
      const res = await fetch(`${BASE}/api/runs/${run.data.runId}/events`);
      const body = await res.text();
      for (const line of body.split("\n")) {
        if (!line.startsWith("data:")) continue;
        try {
          events.push(JSON.parse(line.slice(5)));
        } catch {
          /* not an event */
        }
      }
      const tools = events.filter((e) => e.t === "tool_up" && e.patch?.status).map((e) => `${e.patch.status}:${e.patch.summary || ""}`);
      ok("the file was written", tools.some((t) => /created|updated/i.test(t)), tools.join(" | ") || "no tool event");
      ok("the tool did not fail", !tools.some((t) => /^error/.test(t)), tools.join(" | "));

      /* the workspace really holds the whole file */
      const proj = await req("/projects/for-chat", { method: "POST", body: { chatId: chat.data.id } });
      const file = await req(`/workspace/${proj.data?.id}/file?path=${encodeURIComponent("snake.html")}`);
      const content = String(file.data?.content || "");
      ok("the file exists in the workspace", content.length > 0, `${file.status} ${JSON.stringify(file.data).slice(0, 200)}`);
      ok("the file has the whole content — not only the first lines", content.includes("</html>") && content.includes("<canvas") && content.includes("const ctx"), `${content.length} bytes: ${JSON.stringify(content.slice(0, 120))}`);
      ok("the file has every line of the page", content.split("\n").length >= PAGE.split("\n").length - 1, `${content.split("\n").length} lines, expected ${PAGE.split("\n").length}`);
    }
    await req(`/chats/${chat.data.id}`, { method: "DELETE" });
    await req(`/providers/${provider.data.id}`, { method: "DELETE" });
  }
}

server.close();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/**
 * Tests the tool protocol of the agent with every usable provider.
 *
 *   node scripts/agent-tools.mjs http://localhost:3001
 *
 * For each provider with a chat model the agent gets a task that needs three
 * tools (write a file, read it, list the folder). The test checks that the
 * model really used the tools, that the names and the arguments are right and
 * that the files arrived in the workspace.
 */
const BASE = (process.argv[2] || "http://localhost:3001").replace(/\/+$/, "");

async function req(path, { method = "GET", body } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try {
    return { status: res.status, data: text ? JSON.parse(text) : null };
  } catch {
    return { status: res.status, data: { raw: text.slice(0, 200) } };
  }
}

async function events(runId, timeoutMs = 300_000) {
  const out = [];
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/api/runs/${runId}/events`, { signal: ac.signal });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (block.startsWith("data:")) out.push(JSON.parse(block.slice(5)));
        if (out.some((e) => e.t === "end")) {
          ac.abort();
          return out;
        }
      }
    }
  } catch {
    /* timeout */
  } finally {
    clearTimeout(timer);
  }
  return out;
}

const providers = (await req("/providers")).data || [];
const targets = [];
for (const p of providers) {
  if (p.enabled === false) continue;
  /* Only the free providers without a key are used — the private providers of
     the user stay untouched. ANY_PROVIDER=1 tests them too. */
  if (p.requiresKey !== false && !process.env.ANY_PROVIDER) continue;
  for (const m of p.models || []) {
    if ((m.kinds || ["chat"]).includes("chat") && m.enabled !== false) {
      targets.push({ provider: p, model: m });
      break;
    }
  }
}

// Free providers are paced (Pollinations allows one answer every 45 seconds),
// so the models are tested one after the other.
const GAP = Number(process.env.GAP || 50_000);

console.log(`\nAgent tool test — ${BASE}\n`);
const results = [];
let fails = 0;

for (const t of targets) {
  const ref = `${t.provider.id}::${t.model.id}`;
  let tools = [];
  let done = [];
  let ids = [];
  let finished = new Set();
  let end = null;
  let text = "";
  let fileOk = false;
  let upstream = "";

  // A free provider can be rate limited, so the run is repeated once.
  for (let attempt = 0; attempt < 2; attempt++) {
    const chat = await req("/chats", { method: "POST", body: {} });
    const chatId = chat.data?.id;
    const run = await req("/runs", {
      method: "POST",
      body: {
        chatId,
        text: "Create a file tool-test.txt with the content 'agent tools work', then read that file and list the files of the workspace.",
        ref,
        flags: { agent: true },
      },
    });
    const evs = await events(run.data?.runId);
    tools = evs.filter((e) => e.t === "tool").map((e) => e.part?.name);
    done = evs.filter((e) => e.t === "tool_up" && e.patch?.status === "done");
    ids = evs.filter((e) => e.t === "tool").map((e) => e.part?.id);
    finished = new Set(evs.filter((e) => e.t === "tool_up" && e.patch?.status).map((e) => e.id));
    end = evs.find((e) => e.t === "end");
    text = evs.filter((e) => e.t === "text").map((e) => e.d).join("");
    const err = evs.find((e) => e.t === "error" || e.t === "status" && /HTTP|error/i.test(e.text || ""));
    upstream = (err?.text || err?.detail || "").slice(0, 160);

    const proj = await req("/projects/for-chat", { method: "POST", body: { chatId } });
    if (proj.data?.id) {
      const f = await req(`/workspace/${proj.data.id}/file?path=tool-test.txt`);
      fileOk = (f.data?.content || "").includes("agent tools work");
    }
    await req(`/chats/${chatId}`, { method: "DELETE" });
    if (tools.length) break;
    if (attempt === 0) await new Promise((r) => setTimeout(r, GAP));
  }

  const problems = [];
  const hanging = ids.filter((id) => !finished.has(id)).length;
  /* A provider that is at its limit or out of credits is not a fault of the app. */
  const upstreamDown = /429|rate limit|allowance|no credits|no credit|quota|HTTP 5\d\d/i.test(upstream || "");
  if (!tools.length) problems.push(upstream ? `the provider answered with an error: ${upstream}` : "no tool was called");
  if (tools.some((n) => !n || String(n).includes("<"))) problems.push(`a wrong tool name: ${JSON.stringify(tools)}`);
  if (hanging) problems.push(`${hanging} of ${tools.length} tools stayed open`);
  if (end?.status !== "done" && tools.length) problems.push(`the run ended with ${end?.status}`);
  if (tools.length && !fileOk) problems.push("the file was not written");

  const line = `${t.provider.name} / ${t.model.id}: ${tools.length} tools [${tools.join(", ")}]${problems.length ? " — " + problems.join("; ") : " ✓"}`;
  results.push(line);
  /* A provider that is out of credits or at its limit is skipped, not failed. */
  if (problems.length && !(upstreamDown && !tools.length)) fails++;
  console.log(problems.length ? `  ✗ ${line}` : `  ✓ ${line}`);
  if (text) console.log(`      answer: ${text.slice(0, 120).replace(/\n/g, " ")}`);

  if (targets.indexOf(t) < targets.length - 1) await new Promise((r) => setTimeout(r, GAP));
}

console.log(`\n  ${targets.length - fails} of ${targets.length} providers worked\n`);
process.exit(fails ? 1 : 0);

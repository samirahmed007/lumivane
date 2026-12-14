#!/usr/bin/env node
/**
 * Smoke test of a running Lumivane instance.
 *
 *   node scripts/smoke.mjs http://localhost:3001
 *
 * It walks through the features that must work everywhere: providers (create,
 * fetch models, keep / replace / remove the key), chat, the agent with its two
 * tool protocols, stop and resume, the workspace (files, tree, search, stats),
 * the terminal, publishing, the skills, the connector status and the gateway.
 */
const BASE = (process.argv[2] || "http://localhost:3001").replace(/\/+$/, "");
let pass = 0;
let fail = 0;
const results = [];

const ok = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    results.push(`  ✓ ${name}`);
  } else {
    fail++;
    results.push(`  ✗ ${name} ${extra}`);
  }
};

async function req(path, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: body ? { "content-type": "application/json", ...headers } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: res.status, data };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Read the events of a run until it ends. */
async function events(runId, timeoutMs = 240_000) {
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

/** Every chat model that can be used for a test. */
const modelCandidates = async () => {
  const p = await req("/providers");
  const providers = Array.isArray(p.data) ? p.data : [];
  const out = [];
  for (const prov of providers) {
    if (prov.enabled === false) continue;
    /* Only the free providers without a key are used — a private provider of
       the user is never touched by a test. */
    if (prov.requiresKey !== false && !process.env.ANY_PROVIDER) continue;
    const list = Array.isArray(prov.models) ? prov.models : [];
    for (const m of list) {
      if (m.enabled === false || !m.id) continue;
      const kinds = Array.isArray(m.kinds) ? m.kinds : [];
      if (kinds.length && !kinds.includes("chat")) continue;
      out.push({ ref: `${prov.id}::${m.id}`, provider: prov, model: m });
    }
  }
  return out;
};

/** The error of a run that tells that the model is not usable right now. */
const modelUnavailable = (end) => {
  const msg = String(end?.error || "");
  if (!msg) return "";
  if (/429|rate limit|allowance used up|no credits|quota|too many requests/i.test(msg)) return msg;
  return "";
};

console.log(`\nLumivane smoke test — ${BASE}\n`);

/* ── health ── */
const health = await req("/health");
ok("health", health.status === 200 && health.data?.ok, JSON.stringify(health.data));

/* ── capabilities ── */
const caps = await req("/capabilities");
ok("capabilities", health.status === 200 && typeof caps.data?.workspace === "boolean", JSON.stringify(caps.data));

/* ── connector ── */
const bridge = await req("/bridge/status");
ok("connector status", bridge.status === 200 && typeof bridge.data?.configured === "boolean", JSON.stringify(bridge.data));

/* ── providers ── */
const provs = await req("/providers");
ok("providers list", provs.status === 200 && Array.isArray(provs.data), String(provs.status));

const name = "smoke-" + Date.now().toString(36);
const created = await req("/providers", {
  method: "POST",
  body: { name, baseUrl: "https://api.openai.com/v1", apiKey: "sk-smoke-test", endpoints: [{ url: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini", id: "e1", enabled: true }] },
});
ok("provider created", created.status === 200 && created.data?.id, JSON.stringify(created.data));
const pid = created.data?.id;

/* the key is kept when nothing is sent */
const patched = await req(`/providers/${pid}`, { method: "PUT", body: { name: name + " (edited)" } });
const list1 = await req("/providers");
const p1 = (Array.isArray(list1.data) ? list1.data : []).find((x) => x.id === pid);
ok("key kept without a new one", p1 && p1.apiKey === "sk-smoke-test", JSON.stringify(p1?.apiKey));
ok("name changed", p1?.name === name + " (edited)", p1?.name);

/* an empty key removes it */
await req(`/providers/${pid}`, { method: "PUT", body: { apiKey: "" } });
const list2 = await req("/providers");
const p2 = (Array.isArray(list2.data) ? list2.data : []).find((x) => x.id === pid);
ok("key removed", !p2?.apiKey, JSON.stringify(p2?.apiKey));

/* the endpoints of the provider can be fetched */
const fetched = await req(`/providers/${pid}/fetch-models`, { method: "POST", body: {} });
ok("fetch models", fetched.status === 200 || fetched.status === 502, `${fetched.status} ${JSON.stringify(fetched.data).slice(0, 120)}`);

/* the model catalogue: a fetch adds models, it never removes them */
{
  const list = (await req("/providers")).data || [];
  const pol = list.find((p) => p.id === "pollinations");
  if (pol) {
    const beforeIds = (pol.models || []).map((m) => m.id);
    const r = await req("/providers/pollinations/fetch-models", { method: "POST", body: {} });
    const after = r.data?.models || [];
    const afterIds = after.map((m) => m.id);
    ok("the fetch keeps every model", beforeIds.every((id) => afterIds.includes(id)), `${beforeIds.join(",")} → ${afterIds.join(",")}`);
    const fast = after.find((m) => m.id === "openai-fast");
    ok("the capabilities come from the provider", !!fast && fast.tools === true && fast.reasoning === true, JSON.stringify(fast));
    const chat = after.filter((m) => (m.kinds || []).includes("chat"));
    const image = after.filter((m) => (m.kinds || []).includes("image"));
    ok("the models are sorted into chat and image", chat.length > 0 && image.length > 0, `chat=${chat.length} image=${image.length}`);
  } else {
    ok("the pollinations provider exists", false, "not found");
  }
}

/* the provider works as a route (the answer may fail — the key is fake) */
await req(`/providers/${pid}`, { method: "DELETE" });

const candidates = await modelCandidates();
ok("a free model is available", candidates.length > 0, "no model found");
/* The models are tried one after the other — a provider can be at its rate
   limit while another one still answers. */
let em = candidates[0] || null;
const emNotes = [];

/* ── chat ── */
let chatId = null;
if (em) {
  const chat = await req("/chats", { method: "POST", body: {} });
  chatId = chat.data?.id;
  ok("chat created", !!chatId, JSON.stringify(chat.data));

  for (const cand of candidates) {
    const run = await req("/runs", { method: "POST", body: { chatId, text: "Answer with the word: ready. Nothing else.", ref: cand.ref, flags: {} } });
    ok("run started", !!run.data?.runId, JSON.stringify(run.data));
    if (!run.data?.runId) continue;
    const evs = await events(run.data.runId, 120_000);
    const end = evs.find((e) => e.t === "end");
    const text = evs.filter((e) => e.t === "text").map((e) => e.d).join("");
    if (end?.status === "done" && text.length > 0) {
      ok("chat answered", true, "");
      em = cand;
      break;
    }
    const why = modelUnavailable(end);
    emNotes.push(`${cand.ref}: ${why || end?.status || "no answer"}`);
    ok("chat answered", false, `${cand.ref} ${why || JSON.stringify(end).slice(0, 160)}`);
  }
}

/* ── agent (text tool protocol) ── */
if (em) {
  const chat = await req("/chats", { method: "POST", body: {} });
  const run = await req("/runs", { method: "POST", body: { chatId: chat.data?.id, text: "Create a file smoke.txt with the text 'hello' and then list the files.", ref: em.ref, flags: { agent: true } } });
  const evs = await events(run.data?.runId, 300_000);
  const tools = evs.filter((e) => e.t === "tool").map((e) => e.part?.name);
  const ids = evs.filter((e) => e.t === "tool").map((e) => e.part?.id);
  const finished = new Set(evs.filter((e) => e.t === "tool_up" && e.patch?.status).map((e) => e.id));
  const okCount = evs.filter((e) => e.t === "tool_up" && e.patch?.status === "done").length;
  ok("agent called a tool", tools.length > 0, JSON.stringify(tools));
  ok("the tool names are known", tools.every((t) => !!t && !t.includes("<")), JSON.stringify(tools));
  ok("the tool finished", tools.length > 0 && ids.every((id) => finished.has(id)), `${okCount}/${tools.length} done, ${ids.filter((id) => !finished.has(id)).length} hanging`);
}

/* ── stop ── */
if (em) {
  const chat = await req("/chats", { method: "POST", body: {} });
  const run = await req("/runs", { method: "POST", body: { chatId: chat.data?.id, text: "Write a very long story about the sea, at least 40 paragraphs.", ref: em.ref, flags: {} } });
  await sleep(1500);
  const stopped = await req(`/runs/${run.data?.runId}/stop`, { method: "POST", body: {} });
  ok("stop accepted", stopped.status === 200, `${stopped.status}`);
  const evs = await events(run.data?.runId, 60_000);
  const end = evs.find((e) => e.t === "end");
  ok("the run ended as stopped", end?.status === "stopped", JSON.stringify(end));
}

/* ── resume ── */
if (em && chatId) {
  const run = await req("/runs", { method: "POST", body: { chatId, text: "And now say: done.", ref: em.ref, flags: {}, resume: true } });
  ok("resume accepted", run.status === 200 && !!run.data?.runId, `${run.status} ${JSON.stringify(run.data).slice(0, 120)}`);
}

/* ── workspace ── */
const chat = await req("/chats", { method: "POST", body: {} });
const proj = await req("/projects/for-chat", { method: "POST", body: { chatId: chat.data?.id } });
ok("workspace created", !!proj.data?.id, JSON.stringify(proj.data));
if (proj.data?.id) {
  const pid2 = proj.data.id;
  const write = await req(`/workspace/${pid2}/file`, { method: "PUT", body: { path: "smoke.txt", content: "hello smoke" } });
  ok("file written", write.status === 200, JSON.stringify(write.data));
  const read = await req(`/workspace/${pid2}/file?path=smoke.txt`);
  ok("file read", read.data?.content === "hello smoke", JSON.stringify(read.data).slice(0, 120));
  const tree = await req(`/workspace/${pid2}/tree?path=`);
  ok("file tree", Array.isArray(tree.data) && tree.data.some((e) => e.name === "smoke.txt"), JSON.stringify(tree.data).slice(0, 120));
  const search = await req(`/workspace/${pid2}/search?q=smoke`);
  ok("search inside the files", Array.isArray(search.data?.results) && search.data.results.length > 0, JSON.stringify(search.data).slice(0, 120));
  const stats = await req(`/workspace/${pid2}/stats`);
  ok("workspace stats", stats.status === 200 && stats.data?.files >= 1, JSON.stringify(stats.data).slice(0, 160));
  const term = await req(`/terminal/${pid2}/exec`, { method: "POST", body: { command: "echo smoke-terminal" } });
  ok("terminal command", term.status === 200, JSON.stringify(term.data));
  const pub = await req(`/workspace/${pid2}/publish`, { method: "POST", body: { dir: "" } });
  ok("publish (no index.html → a clear error)", pub.status === 200 || pub.status === 400, String(pub.status));
}

/* ── skills ── */
const skills = await req("/skills");
ok("skills", skills.status === 200 && Array.isArray(skills.data) && skills.data.length > 0, String(skills.status));

/* ── gateway ── */
const gw = await fetch(`${BASE}/v1/models`).catch(() => null);
ok("gateway models", !!gw, "no answer");

if (emNotes.length) console.log(`\n  models that were at their limit:\n    ${emNotes.join("\n    ")}`);
console.log(results.join("\n"));
console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

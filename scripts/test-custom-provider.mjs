#!/usr/bin/env node
/**
 * The custom providers of Lumivane — end to end, with a real HTTP server.
 *
 *   node scripts/test-custom-provider.mjs http://localhost:3001
 *
 * A small server stands in for an OpenAI-compatible provider. It asks for the
 * key in a way that many providers use — in a header of its own, or in the
 * query string. Lumivane has to find that way by itself (the "auto-configure"),
 * clean a key that was copied with a "Bearer " in front of it and fetch the
 * models of the provider.
 *
 * Nothing of Lumivane is mocked: the app talks to the server over HTTP.
 */
import { createServer } from "node:http";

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
    data = { raw: text.slice(0, 200) };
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

/* ───────────── the provider that stands in for a real one ───────────── */
const KEY = "test-key-abc123";
/** The way every provider wants the key. */
const STYLES = {
  header: { header: "x-api-key", prefix: "" },
  query: { header: "", prefix: "", query: "api_key" },
  bearer: { header: "Authorization", prefix: "Bearer " },
};
const seen = { authHeaders: new Set(), query: new Set(), paths: new Set() };

/**
 * A provider that only accepts ONE way of sending the key — like the real
 * ones. Lumivane has to find it.
 */
let required = "header";
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  seen.paths.add(url.pathname);
  for (const h of ["authorization", "x-api-key", "api-key"]) if (req.headers[h]) seen.authHeaders.add(h);
  if (url.searchParams.get("api_key")) seen.query.add("api_key");
  if (url.searchParams.get("key")) seen.query.add("key");

  const auth = req.headers["x-api-key"] || req.headers["api-key"];
  const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const queryKey = url.searchParams.get("api_key") || url.searchParams.get("key");
  const ok =
    required === "header" ? auth === KEY :
    required === "api-key" ? req.headers["api-key"] === KEY :
    required === "query" ? queryKey === KEY :
    bearer === KEY;

  const json = (code, body) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  if (url.pathname.endsWith("/models")) {
    if (!ok) return json(401, { error: { message: "API key invalid.", code: "invalid_api_key" } });
    return json(200, { object: "list", data: [{ id: "model-alpha" }, { id: "model-beta" }] });
  }
  if (url.pathname.endsWith("/chat/completions")) {
    if (!ok) return json(401, { error: { message: "API key invalid.", code: "invalid_api_key" } });
    return json(200, { choices: [{ message: { role: "assistant", content: "the answer of the test provider" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  }
  if (url.pathname.endsWith("/images/generations")) {
    if (!ok) return json(401, { error: { message: "API key invalid." } });
    return json(200, { data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" }] });
  }
  json(404, { error: "not found" });
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/v1`;

console.log(`\nCustom providers — ${BASE}\n`);
console.log(`  (the test provider listens on ${base})\n`);

/* Is the test provider reachable from the app? A cloud instance cannot reach
   a server on this computer — those cases are skipped then, not failed. */
let reachable = true;
{
  const probe = await req("/providers", { method: "POST", body: { name: "Test Reachability", baseUrl: base, apiKey: KEY } });
  const id = probe.data?.id;
  if (!id) {
    console.log("  · the app did not take the provider — the providers with a server on this computer are skipped\n");
    reachable = false;
  } else {
    const fetched = await req(`/providers/${id}/fetch-models`, { method: "POST" });
    await req(`/providers/${id}`, { method: "DELETE" });
    const msg = String(fetched.data?.error || "");
    if (/fetch failed|network|ENOTFOUND|ECONNREFUSED|getaddrinfo/i.test(msg)) {
      console.log(`  · the test provider is not reachable from this instance (${msg.slice(0, 120)})`);
      console.log("    (the providers with a server on this computer are skipped — the public one is still tested)\n");
      reachable = false;
    }
  }
}

const cases = [
  { id: "header", name: "Test Header", style: "header", pasted: KEY },
  { id: "query", name: "Test Query", style: "query", pasted: KEY },
  { id: "bearer", name: "Test Bearer", style: "bearer", pasted: KEY },
  // a key that was copied with the scheme in front of it
  { id: "pasted", name: "Test Pasted", style: "header", pasted: `Bearer ${KEY}` },
];

const created = [];
try {
  for (const c of reachable ? cases : []) {
    required = c.style === "pasted" ? "header" : c.style;
    /* the provider is created exactly like in the app */
    const created_ = await req("/providers", {
      method: "POST",
      body: { name: c.name, baseUrl: base, apiKey: c.pasted },
    });
    ok(`${c.name}: the provider is created`, created_.status === 200 && !!created_.data?.id, `${created_.status} ${JSON.stringify(created_.data).slice(0, 160)}`);
    if (!created_.data?.id) continue;
    created.push(created_.data.id);

    /* the endpoints are detected */
    const detect = await req(`/providers/${created_.data.id}/detect`, { method: "POST" });
    ok(`${c.name}: the endpoints are detected`, detect.status === 200 && !!(detect.data?.endpoints?.chat), `${detect.status} ${JSON.stringify(detect.data).slice(0, 200)}`);

    /* the models are fetched */
    const fetched = await req(`/providers/${created_.data.id}/fetch-models`, { method: "POST" });
    const models = fetched.data?.models || [];
    const ids = models.map((m) => m.id);
    ok(`${c.name}: the models are fetched`, fetched.status === 200 && ids.includes("model-alpha") && ids.includes("model-beta"), `${fetched.status} ${JSON.stringify(fetched.data).slice(0, 200)}`);

    /* the models have their capabilities */
    const alpha = models.find((m) => m.id === "model-alpha");
    ok(`${c.name}: the capabilities are known`, !!alpha && (alpha.kinds || []).includes("chat"), JSON.stringify(alpha));

    /* the image endpoint is detected and the image is made with it */
    ok(`${c.name}: the image endpoint is detected`, !!detect.data?.endpoints?.image, JSON.stringify(detect.data?.endpoints));
    const media = await req("/media/image", {
      method: "POST",
      body: { prompt: "a small red dot", providerId: created_.data.id, modelId: "model-alpha", width: 64, height: 64, n: 1 },
    });
    const item = Array.isArray(media.data) ? media.data[0] : media.data;
    ok(`${c.name}: the image is made`, media.status === 200 && !!item?.file, `${media.status} ${JSON.stringify(media.data).slice(0, 200)}`);
    if (item?.id) {
      const file = await fetch(`${BASE}/api/media/file/${item.id}`);
      ok(`${c.name}: the image is served`, file.ok, `HTTP ${file.status}`);
      await req(`/media/${item.id}`, { method: "DELETE" });
    }

    /* the provider answers — the key is used in the way the provider wants */
    const chat = await req("/chats", { method: "POST", body: {} });
    const run = await req("/runs", {
      method: "POST",
      body: { chatId: chat.data?.id, text: "Say: ready", ref: `${created_.data.id}::model-alpha`, flags: {} },
    });
    ok(`${c.name}: the run starts`, !!run.data?.runId, `${run.status} ${JSON.stringify(run.data).slice(0, 160)}`);
    if (run.data?.runId) {
      const res = await fetch(`${BASE}/api/runs/${run.data.runId}/events`);
      const body = await res.text();
      const text = body.split("\n").filter((l) => l.startsWith("data:")).map((l) => { try { return JSON.parse(l.slice(5)); } catch { return {}; } });
      const answer = text.filter((e) => e.t === "text").map((e) => e.d).join("");
      const end = text.find((e) => e.t === "end");
      ok(`${c.name}: the provider answers`, answer.includes("the answer of the test provider"), `${JSON.stringify(end).slice(0, 200)}`);
    }
    if (chat.data?.id) await req(`/chats/${chat.data.id}`, { method: "DELETE" });
  }

  /* the way of sending the key is found — the app tried the usual ones */
  if (reachable) {
    ok("the key was tried in a header", seen.authHeaders.size >= 2, `headers: ${[...seen.authHeaders].join(", ")}`);
    ok("the key was also tried in the query", seen.query.size > 0, `query: ${[...seen.query].join(", ")}`);
  }

  /* a provider that is reachable from everywhere — a public one without a key */
  {
    const pub = await req("/providers", { method: "POST", body: { name: "Test Public", baseUrl: "https://text.pollinations.ai" } });
    const id = pub.data?.id;
    ok("a public provider is created", !!id, `${pub.status} ${JSON.stringify(pub.data).slice(0, 160)}`);
    if (id) {
      created.push(id);
      const detect = await req(`/providers/${id}/detect`, { method: "POST" });
      ok("the endpoints of the public provider are detected", !!detect.data?.endpoints?.chat, JSON.stringify(detect.data?.endpoints));
      const fetched = await req(`/providers/${id}/fetch-models`, { method: "POST" });
      const ids = (fetched.data?.models || []).map((m) => m.id);
      ok("the models of the public provider are fetched", fetched.status === 200 && ids.length > 0, `${fetched.status} ${JSON.stringify(fetched.data).slice(0, 200)}`);
      const chat = await req("/chats", { method: "POST", body: {} });
      const run = await req("/runs", { method: "POST", body: { chatId: chat.data?.id, text: "Say: ready", ref: `${id}::${ids[0]}`, flags: {} } });
      if (run.data?.runId) {
        const res = await fetch(`${BASE}/api/runs/${run.data.runId}/events`);
        const body = await res.text();
        const events = body.split("\n").filter((l) => l.startsWith("data:")).map((l) => { try { return JSON.parse(l.slice(5)); } catch { return {}; } });
        const answer = events.filter((e) => e.t === "text").map((e) => e.d).join("");
        ok("the public provider answers", answer.length > 0, JSON.stringify(events.find((e) => e.t === "end")).slice(0, 200));
      } else {
        ok("the public provider answers", false, `${run.status} ${JSON.stringify(run.data).slice(0, 160)}`);
      }
      if (chat.data?.id) await req(`/chats/${chat.data.id}`, { method: "DELETE" });
    }
  }

  /* a wrong key is reported with a clear reason */
  const wrong = reachable ? await req("/providers", { method: "POST", body: { name: "Test Wrong", baseUrl: base, apiKey: "sk-wrong-key" } }) : { data: null };
  if (wrong.data?.id) {
    created.push(wrong.data.id);
    const fetched = await req(`/providers/${wrong.data.id}/fetch-models`, { method: "POST" });
    const msg = String(fetched.data?.error || "");
    ok("a wrong key is reported with the reason", fetched.status !== 200 && /rejected|invalid/i.test(msg), `${fetched.status} ${msg.slice(0, 200)}`);
    ok("the reason names the ways that were tried", /Tried:/i.test(msg), msg.slice(0, 300));
  }
} finally {
  for (const id of created) await req(`/providers/${id}`, { method: "DELETE" });
  server.close();
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/**
 * Brings an instance back to a fresh state — the state a release should have.
 *
 *   node scripts/fresh-release.mjs http://localhost:3001
 *   node scripts/fresh-release.mjs https://lumivane-mu.vercel.app --dry
 *
 * It removes everything that a test leaves behind:
 *   • the chats (and with them the workspace projects and their files),
 *   • the generated media (and the files in the store),
 *   • the custom providers (only the ones whose name starts with "smoke-",
 *     "test" or "c-" — a private provider of the user stays).
 *
 * The built-in providers, the skills and the settings are kept — they belong
 * to the installation, not to a test.
 */
const BASE = (process.argv[2] || "http://localhost:3001").replace(/\/+$/, "");
const DRY = process.argv.includes("--dry");
const KEEP_CUSTOM = process.env.KEEP_CUSTOM === "1";

async function req(path, { method = "GET", body } = {}) {
  try {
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
  } catch (e) {
    return { status: 0, data: { error: String(e?.message || e) } };
  }
}

console.log(`\nFresh release — ${BASE}${DRY ? " (dry run)" : ""}\n`);

const health = await req("/health");
if (health.status !== 200) {
  console.error(`  ✗ the instance does not answer (${health.status})`);
  process.exit(1);
}
console.log(`  · storage: ${health.data?.storage} · media: ${health.data?.media}`);

/* ── chats (with their projects and files) ── */
let chats = (await req("/chats")).data;
if (!Array.isArray(chats)) chats = [];
console.log(`  · ${chats.length} chat(s)`);
for (const c of chats) {
  if (!DRY) {
    const r = await req(`/chats/${c.id}`, { method: "DELETE" });
    if (r.status !== 200 && r.status !== 404) console.log(`      ! chat ${c.id}: HTTP ${r.status}`);
  }
}

/* ── media (and the files in the store) ── */
const media = (await req("/media")).data;
const items = Array.isArray(media) ? media : [];
console.log(`  · ${items.length} media file(s)`);
for (const m of items) {
  if (!DRY) {
    const r = await req(`/media/${m.id}`, { method: "DELETE" });
    if (r.status !== 200 && r.status !== 404) console.log(`      ! media ${m.id}: HTTP ${r.status}`);
  }
}

/* ── the custom providers of the tests ── */
const providers = (await req("/providers")).data;
const list = Array.isArray(providers) ? providers : [];
const custom = list.filter((p) => !p.builtin && (KEEP_CUSTOM ? false : /^(smoke|test|c-)/i.test(p.id) || /^(smoke|test)/i.test(p.name || "")));
console.log(`  · ${custom.length} custom provider(s) of the tests`);
for (const p of custom) {
  if (!DRY) {
    const r = await req(`/providers/${p.id}`, { method: "DELETE" });
    if (r.status !== 200 && r.status !== 404) console.log(`      ! provider ${p.id}: HTTP ${r.status}`);
  }
}

/* ── the result ── */
const after = {
  chats: ((await req("/chats")).data || []).length,
  media: ((await req("/media")).data || []).length,
  custom: ((await req("/providers")).data || []).filter((p) => !p.builtin).length,
};
console.log(`\n  chats: ${after.chats} · media: ${after.media} · custom providers: ${after.custom}\n`);
if (!DRY && (after.chats || after.media)) {
  console.error("  ✗ something is left — the instance is not fresh");
  process.exit(1);
}
console.log("  ✓ the instance is fresh\n");

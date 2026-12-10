---
name: single-file-ai-router
description: Build a single-file, provider-agnostic AI router web app (multi-provider chat with fallback chains) where every model id comes from real provider catalogs and the engine is shared between the browser and an exported Node gateway.
---

# Single-file AI router app

Use when asked for a multi-provider AI chat/router app, an LLM gateway page, or a "fallback chain across providers" tool that must ship as one self-contained HTML file.

## Steps

1. Split the engine from the UI. Engine modules register with `ENGINE_MODULES.push(function (E) { ... })` and a small loader builds `Engine`; the same files run in Node (`module.exports`) for tests and for an exported gateway server.
2. Fix the provider-config contract before writing any UI: `{ id, protocol, baseUrl, apiKey, keyRequired, auth, authHeader, authValue, pathChat, pathModels, staticParams, thinking, timeoutMs, stallMs, relay, media, enabled, models[] }`.
3. Router API: `router.run({ route, messages, tools, thinking, maxTokens, signal }, { onEvent(ev, attempt), onAttempt(phase, attempt) })`; candidates are skipped for `provider.enabled === false`, `model.enabled === false`, or a missing required key, each with a note.
4. Download the live model catalogs first (one JSON per provider plus a `.meta` with url, status and CORS header), then generate the starter model lists with a script. Never type model ids by hand.
5. Probe every endpoint once without a key to classify it: answers keyless, needs a key (401), region or bot blocked (403), and whether it sends `Access-Control-Allow-Origin`.
6. Build by concatenating sorted `js/*.js` files into one inline script; reject any literal `<script` in the sources; keep CSS inline too.

## Quality standards

- Every model id must trace back to a dated catalog file; lists derived from another catalog's naming (for example OpenRouter ids reused for a vendor's own API) are flagged as unverified in the UI.
- Engine behaviour is covered by tests against a local mock provider, never against real services.
- Starter ids that could not be fetched are an empty list plus a "Fetch models" hint, not a guess.

## Pitfalls

- Ids that contain `|` break a naive `split('|')` spec parser; match with a regex anchored at the end (`^(.*)\|([a-z]*)\|([01])$`).
- Catalogs disagree with reality on pricing tiers: a model marked paid in the catalog answered keyless. Record which single id was actually verified.
- Vendors publish a different base URL in their catalog than the one their own client uses; probe both chat endpoints before choosing.
- After moving or editing a file with shell tools, a partial read no longer satisfies the edit precondition; read the whole file again.
- A PWA cannot sit in the desktop tray, and a browser page cannot serve CLI clients; both need a separate local process and must be promised only as an export.

## Lessons added 2026-11-26 (second build session)

- Keep `download/` current after every module: rebuild the single file and refresh the source zip early, because a session can be cut off at any moment. A stale deliverable is worse than an honestly labelled partial one.

- Unit-test pure UI modules in a `vm` sandbox with browser stubs; export top-level `const`s by scanning the source, since lexical bindings are not properties of the sandbox object.

- Cross-realm gotcha in that sandbox: `instanceof Uint8Array` / `ArrayBuffer` fails for outer-realm values. Use `ArrayBuffer.isView()` and `Object.prototype.toString`.

- A dependency-free ZIP reader/writer is ~200 lines with `CompressionStream`/`DecompressionStream` (`deflate-raw`) + a CRC32 table. Validate the writer with the system `unzip -t` and Python `zipfile`, and the reader with archives made by the system `zip` tool.

- Streaming Markdown invariant: rendered HTML length may legitimately shrink while typing (e.g. `---` becomes `<hr>`). Assert only that the cached stable prefix never changes and never shrinks.

- Unknown inline HTML tags: show them literally (escaped) instead of dropping them silently; drop only dangerous tags.

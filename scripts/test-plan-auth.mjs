#!/usr/bin/env node
/**
 * A quick self-test of the plan parser and the key cleaning.
 *   node scripts/test-plan-auth.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

// The sources are TypeScript — compile them on the fly with the TypeScript
// that ships with the project.
const require = createRequire(import.meta.url);
const ts = require("typescript");
const dir = mkdtempSync(path.join(tmpdir(), "lmv-"));

async function load(file, names) {
  let src = readFileSync(file, "utf8");
  // the modules of the test have no imports of their own
  src = src.replace(/^import .*$/gm, "");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const out = path.join(dir, path.basename(file).replace(/\.ts$/, ".mjs"));
  writeFileSync(out, js, "utf8");
  const mod = await import("file://" + out.replace(/\\/g, "/"));
  const picked = {};
  for (const n of names) picked[n] = mod[n];
  return picked;
}

const { parsePlan } = await load("src/lib/plan.ts", ["parsePlan"]);
const { normalizeApiKey, AUTH_STYLES, headersForStyle, urlForStyle } = await load("src/lib/auth.ts", ["normalizeApiKey", "AUTH_STYLES", "headersForStyle", "urlForStyle"]);

let pass = 0;
let fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) {
    pass++;
    console.log("  ✓ " + name);
  } else {
    fail++;
    console.log("  ✗ " + name);
    console.log("      got : " + JSON.stringify(got));
    console.log("      want: " + JSON.stringify(want));
  }
}

console.log("\nThe plan of the agent");

check("the classic format", parsePlan("- [ ] one\n- [~] two\n- [x] three"), [
  { text: "one", status: "todo" },
  { text: "two", status: "doing" },
  { text: "three", status: "done" },
]);

check("a list without a state", parsePlan("- one\n- two"), [
  { text: "one", status: "todo" },
  { text: "two", status: "todo" },
]);

check("a numbered list", parsePlan("1. one\n2) two"), [
  { text: "one", status: "todo" },
  { text: "two", status: "todo" },
]);

check("words instead of boxes", parsePlan("TODO: one\nDoing: two\nDone: three"), [
  { text: "one", status: "todo" },
  { text: "two", status: "doing" },
  { text: "three", status: "done" },
]);

check("check marks", parsePlan("✔ one\n☐ two"), [
  { text: "one", status: "done" },
  { text: "two", status: "todo" },
]);

check("a JSON array", parsePlan('["one","two"]'), [
  { text: "one", status: "todo" },
  { text: "two", status: "todo" },
]);

check("a JSON object", parsePlan('{"items":[{"text":"one","status":"done"},{"title":"two"}]}'), [
  { text: "one", status: "done" },
  { text: "two", status: "todo" },
]);

check("a heading is not an item", parsePlan("Plan:\n- one"), [{ text: "one", status: "todo" }]);

check("an empty plan", parsePlan(""), []);

console.log("\nThe key of a custom provider");

check("a plain key stays", normalizeApiKey("sk-abc123"), "sk-abc123");
check("a key with a Bearer prefix", normalizeApiKey("Bearer sk-abc123"), "sk-abc123");
check("a key with a scheme", normalizeApiKey("Token: sk-abc123"), "sk-abc123");
check("a key in quotes", normalizeApiKey('"sk-abc123"'), "sk-abc123");
check("a key with spaces around it", normalizeApiKey("  sk-abc123  "), "sk-abc123");
check("a key with a line break", normalizeApiKey("sk-abc\n123"), "sk-abc123");
check("an empty key", normalizeApiKey("   "), "");
check("a key with a colon in it", normalizeApiKey("sk_live:abc123"), "sk_live:abc123");
check("a key that is a name and a value", normalizeApiKey("api_key=sk-abc"), "sk-abc");
check("a key with a token name", normalizeApiKey("token: sk-abc"), "sk-abc");
check("no key", normalizeApiKey(undefined), "");

const provider = { id: "c-test", name: "T", baseUrl: "https://api.example.com/v1", requiresKey: true, apiKey: "sk-abc123" };
check("the default style", headersForStyle(provider, AUTH_STYLES[0])["Authorization"], "Bearer sk-abc123");
check("the x-api-key style", headersForStyle(provider, AUTH_STYLES[1])["x-api-key"], "sk-abc123");
check("the raw style", headersForStyle(provider, AUTH_STYLES[3])["Authorization"], "sk-abc123");
check("the query style", urlForStyle(provider, "/models", AUTH_STYLES[4]), "https://api.example.com/v1/models?api_key=sk-abc123");
check("the key in a query keeps the other parameters", urlForStyle(provider, "/models?x=1", AUTH_STYLES[5]), "https://api.example.com/v1/models?x=1&key=sk-abc123");

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

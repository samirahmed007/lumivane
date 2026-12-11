#!/usr/bin/env node
/**
 * A quick self-test of the tool-call parser.
 *   node scripts/test-toolparse.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

// The parser is TypeScript — compile it on the fly with the TypeScript that
// ships with the project.
const require = createRequire(import.meta.url);
const ts = require("typescript");
const src = readFileSync("src/lib/toolparse.ts", "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const dir = mkdtempSync(path.join(tmpdir(), "lmv-"));
const file = path.join(dir, "toolparse.mjs");
writeFileSync(file, js, "utf8");
const { parseToolBlock, findToolCall, toolBlockSpan } = await import("file://" + file.replace(/\\/g, "/"));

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

console.log("\nTool call formats");

// 1 — Lumivane / OpenAI XML
check(
  "xml",
  pick(parseToolBlock(`<tool name="read_file">\n<path>src/app.ts</path>\n<start_line>10</start_line>\n</tool>`)),
  { name: "read_file", args: { path: "src/app.ts", start_line: "10" } },
);

// 2 — GLM style with closing tags
check(
  "function (closed)",
  pick(parseToolBlock(`<function=read_file><parameter=path>a.py</parameter><parameter=start_line>1</parameter></function>`)),
  { name: "read_file", args: { path: "a.py", start_line: "1" } },
);

// 3 — GLM style without closing tags (the report of the user)
check(
  "function (open tags)",
  pick(parseToolBlock(`<function=read_file> <parameter=path> multi_replacejn_multi_file.py <parameter=start_line> 4000\n<parameter=end_line> 6000`)),
  { name: "read_file", args: { path: "multi_replacejn_multi_file.py", start_line: "4000", end_line: "6000" } },
);

// 4 — Hermes / Qwen JSON
check(
  "tool_call json",
  pick(parseToolBlock(`<tool_call>{"name": "read_file", "arguments": {"path": "x.py", "start_line": 1}}</tool_call>`)),
  { name: "read_file", args: { path: "x.py", start_line: "1" } },
);

// 5 — the zero-width space some models put into the tag
check(
  "tool_call json (zero width space)",
  pick(parseToolBlock(`<tool_call>{"name": "list_files", "arguments": {"path": "."}}</tool_call>`)),
  { name: "list_files", args: { path: "." } },
);

// 6 — arg_key / arg_value
check(
  "arg_key/arg_value",
  pick(parseToolBlock(`<tool_call><arg_key>name</arg_key><arg_value>read_file</arg_value><arg_key>path</arg_key><arg_value>x.py</arg_value></tool_call>`)),
  { name: "read_file", args: { path: "x.py" } },
);

// 7 — arg_key / arg_value without a name → the fallback name is used
check(
  "arg_key/arg_value without a name",
  pick(parseToolBlock(`<tool_call><arg_key>path</arg_key><arg_value>x.py</arg_value><arg_key>start_line</arg_key><arg_value>1</arg_value></tool_call>`, "read_file")),
  { name: "read_file", args: { path: "x.py", start_line: "1" } },
);

// 8 — [TOOL_CALL]
check(
  "bracket",
  pick(parseToolBlock(`[TOOL_CALL]read_file {"path": "x.py"}`)),
  { name: "read_file", args: { path: "x.py" } },
);

check("no tool", parseToolBlock("just an answer"), null);

console.log("\nFinding a call inside a longer answer");
check(
  "find in text",
  pick(findToolCall(`I'll read the file now.\n<function=read_file><parameter=path>a.py</parameter></function>`)),
  { name: "read_file", args: { path: "a.py" } },
);
check(
  "find in text (json)",
  pick(findToolCall(`Sure.\n<tool_call>{"name":"search_files","arguments":{"pattern":"useState"}}</tool_call>`)),
  { name: "search_files", args: { pattern: "useState" } },
);

console.log("\nThe block and where it ends");
const span = toolBlockSpan(`answer\n<tool name="read_file"><path>a</path></tool>`);
check("span start", span.start, 7);
check("span style", span.style, "xml");

function pick(p) {
  if (!p) return null;
  return { name: p.name, args: p.args };
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

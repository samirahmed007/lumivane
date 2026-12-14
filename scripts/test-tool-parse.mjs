#!/usr/bin/env node
/*
 * The tool calls of a model are read out of its answer. A file that is written
 * by the agent is usually HTML, JSX, TSX or CSS — and the tags of that code
 * must never be taken for the end of the parameter.
 *
 * This test reads real tool calls (the way a model writes them) and checks
 * that the content arrives whole.
 */
import { parseToolBlock, toolBlockSpan } from "../src/lib/toolparse.ts";

let pass = 0;
let fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? " — " + extra : ""}`);
  }
};

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Snake</title>
  <style>body { margin: 0; }</style>
</head>
<body>
  <canvas id="board"></canvas>
  <script>
    const c = document.getElementById("board");
    if (c) { c.width = 400; }
  </script>
</body>
</html>`;

console.log("\nThe tool call of a model");

/* 1) the XML format of Lumivane */
{
  const block = `<tool name="write_file">
<path>snake.html</path>
<content>${HTML}
</content>
</tool>`;
  const p = parseToolBlock(block);
  ok("the name is read", p?.name === "write_file");
  ok("the path is read", p?.args.path === "snake.html");
  ok("the whole HTML reaches the tool", p?.args.content === HTML, `got ${JSON.stringify(String(p?.args.content).slice(0, 60))}`);
  ok("the block is complete", p?.complete === true);
}

/* 2) the same with the parameter format */
{
  const block = `<function=write_file>
<parameter=path>snake.html</parameter>
<parameter=content>${HTML}
</parameter>
</function>`;
  const p = parseToolBlock(block);
  ok("the parameter format keeps the content whole", p?.args.content === HTML, `got ${JSON.stringify(String(p?.args.content).slice(0, 60))}`);
}

/* 3) a file with a diff inside */
{
  const diff = `<<<<<<< SEARCH
const a = 1;
=======
const a = 2;
>>>>>>> REPLACE`;
  const block = `<tool name="apply_patch">
<path>app.ts</path>
<diff>${diff}
</diff>
</tool>`;
  const p = parseToolBlock(block);
  ok("the diff arrives whole", p?.args.diff === diff, `got ${JSON.stringify(String(p?.args.diff).slice(0, 40))}`);
}

/* 4) a command with tags inside */
{
  const block = `<tool name="run_command">
<command>echo "<b>hello</b>" && ls -la</command>
</tool>`;
  const p = parseToolBlock(block);
  ok("the command arrives whole", p?.args.command === 'echo "<b>hello</b>" && ls -la', `got ${JSON.stringify(p?.args.command)}`);
}

/* 5) a parameter without a closing tag still ends at the next parameter */
{
  const block = `<tool name="write_file">
<path>a.txt</path>
<content>line one
line two
</tool>`;
  const p = parseToolBlock(block);
  ok("a missing closing tag ends at the end of the block", String(p?.args.content).includes("line two"), `got ${JSON.stringify(p?.args.content)}`);
  ok("the path is not part of the content", p?.args.path === "a.txt");
}

/* 6) the span of the block (the streaming uses it) */
{
  const block = `<tool name="write_file">
<path>a.html</path>
<content>${HTML}
</content>
</tool>
Here is the summary.`;
  const span = toolBlockSpan(block);
  ok("the block ends at </tool>", span?.end === block.indexOf("</tool>") + "</tool>".length);
}

/* 7) JSONX/TSX content */
{
  const code = `export default function App() {
  return (
    <div className="p-4">
      <h1>Hello</h1>
    </div>
  );
}`;
  const block = `<tool name="write_file">
<path>app/page.tsx</path>
<content>${code}
</content>
</tool>`;
  const p = parseToolBlock(block);
  ok("a TSX file arrives whole", p?.args.content === code, `got ${JSON.stringify(String(p?.args.content).slice(0, 60))}`);
}

/* 8) the plan items keep their newlines */
{
  const items = `- [ ] one
- [ ] two
- [ ] three`;
  const block = `<tool name="update_plan">
<items>${items}
</items>
</tool>`;
  const p = parseToolBlock(block);
  ok("the plan keeps its lines", String(p?.args.items).split("\n").length === 3, `got ${JSON.stringify(p?.args.items)}`);
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

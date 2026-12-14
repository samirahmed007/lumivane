import { parseToolBlock } from "../../src/lib/toolparse";
const block = `<tool name="write_file">
<path>snake.html</path>
<content><!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Snake</title></head>
<body><canvas id="c"></canvas><script>
console.log("x");
</script></body>
</html>
</content>
</tool>`;
const p = parseToolBlock(block);
console.log("CONTENT >>>", JSON.stringify(p.args.content));
console.log("lines:", p.args.content.split("\n").length);

/** Parse a fenced-code info string / first-line comment to find language + filename. */
export function parseFence(info: string, code: string): { lang: string; filename?: string } {
  const raw = (info || "").trim();
  let lang = raw.split(/[\s:{]/)[0] || "";
  let filename: string | undefined;
  const t = /(?:title|file|filename|path)\s*=\s*["']?([^"'\s]+)["']?/i.exec(raw);
  if (t) filename = t[1];
  if (!filename) {
    const c = /^[\w+#-]+:([^\s]+\.[\w]+)$/.exec(raw.split(/\s/)[0]);
    if (c) {
      filename = c[1];
      lang = raw.split(":")[0];
    }
  }
  if (!filename) {
    const first = code.split("\n", 1)[0];
    const m = /^(?:\/\/|#|--|\/\*|<!--)\s*(?:file(?:name|path)?|path)\s*:\s*([^\s*>]+)/i.exec(first.trim());
    if (m) filename = m[1];
  }
  if (filename) filename = filename.replace(/^\.?\//, "").replace(/\\/g, "/");
  if (filename && (filename.includes("..") || filename.startsWith("/"))) filename = undefined;
  return { lang: lang.toLowerCase(), filename };
}

const EXT: Record<string, string> = {
  javascript: "js", js: "js", jsx: "jsx", typescript: "ts", ts: "ts", tsx: "tsx", python: "py", py: "py", html: "html", css: "css", scss: "scss", json: "json", bash: "sh", sh: "sh", shell: "sh", zsh: "sh",
  markdown: "md", md: "md", yaml: "yml", yml: "yml", sql: "sql", java: "java", c: "c", cpp: "cpp", "c++": "cpp", csharp: "cs", cs: "cs", go: "go", rust: "rs", rs: "rs", php: "php", ruby: "rb", rb: "rb",
  swift: "swift", kotlin: "kt", xml: "xml", svg: "svg", toml: "toml", dockerfile: "Dockerfile", vue: "vue", svelte: "svelte", powershell: "ps1", ps1: "ps1", text: "txt", txt: "txt", csv: "csv", diff: "diff", lua: "lua", r: "r", dart: "dart", graphql: "graphql", ini: "ini", env: "env", mermaid: "mmd",
};
export const extFor = (lang: string) => EXT[lang.toLowerCase()] || (lang ? lang.toLowerCase().replace(/[^a-z0-9]/g, "") : "txt") || "txt";

export const MONACO_LANG: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", py: "python", html: "html", htm: "html", css: "css", scss: "scss", json: "json", md: "markdown", yml: "yaml", yaml: "yaml",
  sh: "shell", sql: "sql", java: "java", c: "c", cpp: "cpp", cs: "csharp", go: "go", rs: "rust", php: "php", rb: "ruby", swift: "swift", kt: "kotlin", xml: "xml", svg: "xml", toml: "ini", vue: "html", lua: "lua", dart: "dart", graphql: "graphql", ps1: "powershell", txt: "plaintext",
};
export const monacoLangFor = (file: string) => MONACO_LANG[file.split(".").pop()?.toLowerCase() || ""] || "plaintext";

/** Extract fenced code blocks with detected filenames from markdown text. */
export function extractBlocks(md: string): { lang: string; filename?: string; code: string }[] {
  const out: { lang: string; filename?: string; code: string }[] = [];
  const re = /```([^\n`]*)\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    const { lang, filename } = parseFence(m[1], m[2]);
    out.push({ lang, filename, code: m[2].replace(/\n$/, "") });
  }
  return out;
}

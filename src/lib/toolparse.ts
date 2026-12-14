/* ──────────────────────────────────────────────────────────────
   Reading tool calls out of a model's answer.

   Models express a tool call in many different ways. Some follow the
   instructions of the system prompt, some use the format they were trained on:

     1. <tool name="read_file"><path>x.ts</path></tool>     Lumivane (OpenAI XML)
     2. <function=read_file><parameter=path>x.ts</parameter></function>
     3. <tool_call>{"name":"read_file","arguments":{"path":"x.ts"}}</tool_call>
     4. <tool_call><arg_key>path</arg_key><arg_value>x.ts</arg_value></tool_call>
     5. [TOOL_CALL]read_file {"path":"x.ts"}

   Every one of them is understood here, so an agent works with any provider —
   not only with the models that happen to support native tool calling.
   ────────────────────────────────────────────────────────────── */

export interface ParsedTool {
  name: string;
  args: Record<string, string>;
  complete: boolean;
  /** Which format the call was written in. */
  style?: "xml" | "function" | "json" | "argkv" | "bracket";
}

/** Parameters whose value is raw text (never trimmed, never JSON-quoted). */
export const BLOCK_PARAMS = new Set(["content", "diff", "command", "args", "task", "items", "text"]);

/**
 * The names of all parameters of the tools. A tag with another name inside a
 * block parameter (the <html> of a file that is written, for example) belongs
 * to the CONTENT of the parameter and not to the next parameter.
 */
export const PARAM_NAMES = new Set([
  "path", "content", "diff", "command", "cwd", "background", "timeout", "query", "url",
  "items", "name", "args", "task", "role", "recursive", "start_line", "end_line",
  "pattern", "include", "pid", "from", "to", "server", "tool", "dir", "paths",
  "old_path", "new_path", "replace", "description", "message", "title",
]);

/** The zero-width space some models put inside the tool tags. */
const clean = (s: string) => s.replace(/\u200b/g, "");

/**
 * A model that mixes the two tool formats writes a tag into the value of a
 * native call ("</path>" instead of "."). The tags are removed here.
 */
export function cleanArgValue(v: string): string {
  let s = String(v ?? "");
  if (!/<[a-zA-Z_/]/.test(s)) return s;
  const paired = /<([a-zA-Z_][\w.-]*)\s*>([\s\S]*?)<\/\1\s*>/.exec(s);
  if (paired) return paired[2].trim();
  s = s.replace(/<\/?[a-zA-Z_][\w.-]*\s*>/g, "").trim();
  return s;
}

/** Turn any JSON value into the raw text the tools expect. */
export function toArgString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return cleanArgValue(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

/** The parameters of a call: they are always raw text. */
export function normalizeArgs(args: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(args)) {
    if (Array.isArray(v)) {
      // A list of plan items is a text, not a JSON array.
      if (k === "items") {
        out[k] = v
          .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? `- [${statusMark((x as Record<string, unknown>).status)}] ${String((x as Record<string, unknown>).text ?? "")}` : String(x)))
          .join("\n");
        continue;
      }
      out[k] = JSON.stringify(v);
      continue;
    }
    out[k] = toArgString(v);
  }
  return out;
}

/** The mark of a plan item: [ ] todo, [~] doing, [x] done. */
function statusMark(status: unknown): string {
  const s = String(status || "").toLowerCase();
  if (s === "done" || s === "x") return "x";
  if (s === "doing" || s === "~") return "~";
  return " ";
}

/* ───────────── the individual formats ───────────── */

/** <k>value</k> */
function parseTagParams(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<([a-zA-Z_][\w.-]*)\s*>/g;
  const hits = [...body.matchAll(re)];
  for (let i = 0; i < hits.length; i++) {
    const tag = hits[i][1];
    const start = hits[i].index + hits[i][0].length;
    const closeTag = `</${tag}>`;
    const close = body.indexOf(closeTag, start);
    let end: number;
    if (BLOCK_PARAMS.has(tag)) {
      /* A block parameter holds raw text — a file, a diff, a command. The
         tags inside it (the <html> of a page that is written) belong to the
         content and must not cut it off. It ends at its own closing tag; if
         the model leaves that out, it ends at the next PARAMETER. */
      if (close >= 0) {
        end = close;
      } else {
        const next = hits.slice(i + 1).find((h) => PARAM_NAMES.has(h[1].toLowerCase()));
        end = next ? next.index : body.length;
      }
    } else {
      // a value ends at its own closing tag or at the next opening tag
      const nextOpen = i + 1 < hits.length ? hits[i + 1].index : body.length;
      end = close >= 0 && close < nextOpen ? close : nextOpen;
    }
    const raw = body.slice(start, end);
    out[tag] = BLOCK_PARAMS.has(tag) ? raw.replace(/^\r?\n/, "").replace(/\r?\n$/, "") : raw.trim();
  }
  return out;
}

/**
 * <parameter=path>value</parameter> — the value may be closed by its own tag
 * or simply by the next parameter (many models leave the closing tag out).
 */
function parseParamEquals(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  const hits = [...body.matchAll(/<parameter\s*=\s*([\w.-]+)\s*>/gi)];
  for (let i = 0; i < hits.length; i++) {
    const start = hits[i].index + hits[i][0].length;
    const close = body.indexOf("</parameter>", start);
    const next = i + 1 < hits.length ? hits[i + 1].index : body.length;
    const end = close >= 0 && close < next ? close : next;
    const raw = body.slice(start, end);
    out[hits[i][1]] = BLOCK_PARAMS.has(hits[i][1]) ? raw.replace(/^\r?\n/, "").replace(/\r?\n$/, "") : raw.trim();
  }
  return out;
}

/** <arg_key>path</arg_key><arg_value>x.ts</arg_value> */
function parseArgKeyValue(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<arg_key>\s*([\w.-]+)\s*<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/gi;
  for (const m of body.matchAll(re)) out[m[1]] = m[2].trim();
  return out;
}

/** The name of a tool inside a JSON body. */
function jsonName(o: Record<string, unknown>): string {
  for (const k of ["name", "tool", "tool_name", "function", "action"]) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (v && typeof v === "object") {
      const n = (v as Record<string, unknown>).name;
      if (typeof n === "string" && n.trim()) return n.trim();
    }
  }
  return "";
}

/** The arguments of a tool inside a JSON body. */
function jsonArgs(o: Record<string, unknown>): Record<string, string> {
  const raw = o.arguments ?? o.args ?? o.parameters ?? o.params ?? o.input ?? o.parameters_json;
  if (raw && typeof raw === "object") return normalizeArgs(raw as Record<string, unknown>);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return normalizeArgs(parsed as Record<string, unknown>);
    } catch {
      /* not json */
    }
    return { input: raw };
  }
  // some models put the parameters next to the name
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (!["name", "tool", "tool_name", "function", "action"].includes(k)) rest[k] = v;
  return normalizeArgs(rest);
}

/* ───────────── the parser ───────────── */

/**
 * Read one tool call out of a text.
 * `fallbackName` is used when the model forgot to name the tool.
 */
export function parseToolBlock(s: string, fallbackName = ""): ParsedTool | null {
  if (!s) return null;
  const text = clean(s);

  /* 1) <tool name="x"> … </tool> */
  const m1 = /^<tool\s+name\s*=\s*["']?([\w.-]+)["']?\s*>/.exec(text.trim());
  if (m1) {
    const body = text.trim().slice(m1[0].length);
    const end = body.indexOf("</tool>");
    const inner = end >= 0 ? body.slice(0, end) : body;
    const args = Object.keys(parseParamEquals(inner)).length && /<parameter\s*=/i.test(inner) ? { ...parseTagParams(inner), ...parseParamEquals(inner) } : parseTagParams(inner);
    return { name: m1[1], args, complete: end >= 0, style: "xml" };
  }

  /* 2) <function=x> … </function> */
  const m2 = /<function\s*=\s*([\w.-]+)\s*>/i.exec(text);
  if (m2) {
    const body = text.slice(m2.index + m2[0].length);
    const end = body.indexOf("</function>");
    const inner = end >= 0 ? body.slice(0, end) : body;
    const args = parseParamEquals(inner);
    const tagged = Object.keys(args).length ? args : parseTagParams(inner);
    return { name: m2[1], args: tagged, complete: end >= 0, style: "function" };
  }

  /* 3 + 4) <tool_call> … </tool_call> */
  const m3 = /<tool_call\s*>/i.exec(text);
  if (m3) {
    const body = text.slice(m3.index + m3[0].length);
    const end = body.search(/<\/tool_call\s*>/i);
    const inner = end >= 0 ? body.slice(0, end) : body;
    const trimmed = inner.trim();
    if (trimmed.startsWith("{")) {
      try {
        const o = JSON.parse(trimmed) as Record<string, unknown>;
        const name = jsonName(o) || fallbackName;
        if (name) return { name, args: jsonArgs(o), complete: true, style: "json" };
      } catch {
        /* not json — try the key/value form */
      }
    }
    const kv = parseArgKeyValue(inner);
    // the name may be one of the pairs
    let name = "";
    const args: Record<string, string> = {};
    for (const [k, v] of Object.entries(kv)) {
      if (!name && ["name", "tool", "tool_name", "function", "action"].includes(k.toLowerCase())) name = v;
      else args[k] = v;
    }
    if (!name) name = fallbackName;
    if (name && (Object.keys(args).length || Object.keys(kv).length)) return { name, args, complete: end >= 0, style: "argkv" };
  }

  /* 5) [TOOL_CALL]name {json} */
  const m5 = /\[TOOL_CALL\]\s*([\w.-]+)\s*([\s\S]*)/i.exec(text);
  if (m5) {
    const rest = m5[2].trim();
    if (rest.startsWith("{")) {
      try {
        const o = JSON.parse(rest) as Record<string, unknown>;
        return { name: m5[1], args: normalizeArgs(o), complete: true, style: "bracket" };
      } catch {
        /* not json */
      }
    }
    // name(arg="value", …)
    const args: Record<string, string> = {};
    const re = /([\w.-]+)\s*=\s*"([^"]*)"|([\w.-]+)\s*=\s*'([^']*)'/g;
    for (const mm of rest.matchAll(re)) {
      const k = mm[1] || mm[3];
      args[k] = mm[2] ?? mm[4] ?? "";
    }
    return { name: m5[1], args, complete: true, style: "bracket" };
  }

  return null;
}

/**
 * Find the first tool call inside a text (whatever format it uses).
 * `fallbackName` is used when the model forgot to name the tool.
 */
export function findToolCall(text: string, fallbackName = ""): ParsedTool | null {
  if (!text) return null;
  const t = clean(text);
  const starts = [t.search(/<tool\s+name\s*=/i), t.search(/<function\s*=/i), t.search(/<tool_call\s*>/i), t.search(/\[TOOL_CALL\]/i)].filter((i) => i >= 0);
  if (!starts.length) return null;
  const at = Math.min(...starts);
  const p = parseToolBlock(t.slice(at), fallbackName);
  return p;
}

/**
 * The tool block inside a text and where it ends — used to hide the call from
 * the answer and to show the tool card instead.
 */
export function toolBlockSpan(text: string): { start: number; end: number; style: string } | null {
  const t = clean(text);
  const cands: { start: number; endTag: string; style: string }[] = [];
  const add = (re: RegExp, endTag: string, style: string) => {
    const m = re.exec(t);
    if (m) cands.push({ start: m.index, endTag, style });
  };
  add(/<tool\s+name\s*=\s*["']?[\w.-]+["']?\s*>/i, "</tool>", "xml");
  add(/<function\s*=\s*[\w.-]+\s*>/i, "</function>", "function");
  add(/<tool_call\s*>/i, "</tool_call>", "tool_call");
  add(/\[TOOL_CALL\]/i, "", "bracket");
  if (!cands.length) return null;
  cands.sort((a, b) => a.start - b.start);
  const c = cands[0];
  if (c.style === "bracket") return { start: c.start, end: t.length, style: c.style };
  const close = t.indexOf(c.endTag, c.start);
  return { start: c.start, end: close >= 0 ? close + c.endTag.length : t.length, style: c.style };
}

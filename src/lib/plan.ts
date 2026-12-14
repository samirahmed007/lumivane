/**
 * The plan of the agent.
 *
 * Models write the plan in many ways — "- [ ] text", "- [x] text", "1. text",
 * "- text", "• text", "TODO: text" or a JSON array. All of them are read, so
 * the plan of the user is never empty because of the format.
 */
export interface PlanItem {
  text: string;
  status: "todo" | "doing" | "done";
}

export function parsePlan(items: string): PlanItem[] {
  const out: PlanItem[] = [];
  const raw = String(items || "").trim();
  if (!raw) return out;

  /* A JSON array or an object with the items. */
  if (raw.startsWith("[") || raw.startsWith("{")) {
    try {
      const j = JSON.parse(raw);
      const arr = Array.isArray(j) ? j : Array.isArray((j as { items?: unknown[] })?.items) ? (j as { items: unknown[] }).items : [];
      for (const it of arr) {
        if (typeof it === "string") {
          const text = it.replace(/^\s*\[([ xX~>/])\]\s*/, "").trim();
          if (text) out.push({ text, status: "todo" });
        } else if (it && typeof it === "object") {
          const o = it as { text?: string; title?: string; task?: string; status?: string; done?: boolean };
          const text = String(o.text || o.title || o.task || "").trim();
          if (!text) continue;
          const st = String(o.status || "").toLowerCase();
          const status: PlanItem["status"] = o.done === true || st === "done" || st === "completed" ? "done" : st === "doing" || st === "in_progress" || st === "in progress" ? "doing" : "todo";
          out.push({ text, status });
        }
      }
    } catch {
      /* not JSON — the lines below are read */
    }
    if (out.length) return out;
  }

  for (let line of raw.split(/\r?\n/)) {
    line = line.trim();
    if (!line) continue;
    if (/^(the )?(plan|todo|to-do|steps?|tasks?|checklist)\s*:?\s*$/i.test(line)) continue;

    // "- [ ] text" / "* [x] text" / "1. [~] text" — the state is written down
    let m = /^(?:[-*+•◦▪□☐☑✔✓✗✘]|\d+[.)])\s*\[([ xX✓✔✗✘~>/-])\]\s*(.+)$/.exec(line);
    if (m) {
      const s = m[1];
      const status: PlanItem["status"] = /[x✓✔]/i.test(s) ? "done" : /[~>/-]/.test(s) ? "doing" : "todo";
      out.push({ text: m[2].trim(), status });
      continue;
    }
    // "✔ text" / "☐ text" / "▶ text" — the symbol is the state
    m = /^([✔✓☑✗✘☐□▢▪◦▶→➜⏳])\s*(.+)$/.exec(line);
    if (m) {
      const s = m[1];
      const status: PlanItem["status"] = /[✔✓☑]/.test(s) ? "done" : /[✗✘]/.test(s) ? "done" : /[▶→➜⏳]/.test(s) ? "doing" : "todo";
      const text = m[2].trim();
      if (text) out.push({ text, status });
      continue;
    }
    // "- text" / "1. text" / "• text" — no state, so it is an open item
    m = /^(?:[-*+•◦▪□☐☑✔✓✗✘]|\d+[.)])\s+(.+)$/.exec(line);
    if (m) {
      const text = m[1].trim();
      if (text) out.push({ text, status: "todo" });
      continue;
    }
    // "TODO: text" / "Done: text" / "Doing: text"
    m = /^(todo|done|doing|in progress|finished)\s*[:\-–]\s*(.+)$/i.exec(line);
    if (m) {
      const kind = m[1].toLowerCase();
      const status: PlanItem["status"] = kind === "done" || kind === "finished" ? "done" : kind === "doing" || kind === "in progress" ? "doing" : "todo";
      out.push({ text: m[2].trim(), status });
    }
  }
  return out;
}

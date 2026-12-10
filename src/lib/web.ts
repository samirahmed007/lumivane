import { errMsg } from "./logbuf";

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36 Lumivane/2";

async function tfetch(url: string, init: RequestInit = {}, ms = 15000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(new Error("timeout")), ms);
  try {
    return await fetch(url, { ...init, signal: ac.signal, headers: { "user-agent": UA, ...(init.headers || {}) } });
  } finally {
    clearTimeout(t);
  }
}

export async function webSearch(q: string, max = 8): Promise<{ hits: SearchHit[]; engine: string; error?: string }> {
  const errors: string[] = [];
  try {
    const r = await tfetch(`https://freeserp.ai/api.php?index=web&q=${encodeURIComponent(q)}`);
    const j = (await r.json()) as { results?: { title: string; url: string; snippet: string }[] };
    if (j.results?.length) return { engine: "freeserp", hits: j.results.slice(0, max).map((x) => ({ title: x.title, url: x.url, snippet: x.snippet })) };
  } catch (e) {
    errors.push("freeserp: " + errMsg(e));
  }
  try {
    const r = await tfetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`);
    const html = await r.text();
    const hits: SearchHit[] = [];
    const re = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) && hits.length < max) {
      let url = m[1];
      const u = /uddg=([^&]+)/.exec(url);
      if (u) url = decodeURIComponent(u[1]);
      hits.push({ url, title: strip(m[2]), snippet: strip(m[3]) });
    }
    if (hits.length) return { engine: "duckduckgo", hits };
  } catch (e) {
    errors.push("ddg: " + errMsg(e));
  }
  try {
    const r = await tfetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&origin=*`);
    const j = (await r.json()) as { query?: { search: { title: string; snippet: string }[] } };
    const hits = (j.query?.search || []).slice(0, max).map((x) => ({ title: x.title, url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(x.title.replace(/ /g, "_")), snippet: strip(x.snippet) }));
    if (hits.length) return { engine: "wikipedia", hits };
  } catch (e) {
    errors.push("wiki: " + errMsg(e));
  }
  return { engine: "none", hits: [], error: errors.join("; ") || "no results" };
}

export function strip(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export async function fetchUrlText(url: string, maxChars = 20000): Promise<string> {
  const r = await tfetch(url, { redirect: "follow" }, 20000);
  const ct = r.headers.get("content-type") || "";
  const raw = await r.text();
  let text = raw;
  if (ct.includes("html")) {
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1];
    const body = raw.replace(/<(nav|header|footer|aside)[\s\S]*?<\/\1>/gi, " ");
    text = (title ? `# ${strip(title)}\n\n` : "") + strip(body.replace(/<\/(p|div|h[1-6]|li|tr|br)>/gi, "\n$&"));
  }
  return `HTTP ${r.status} ${ct}\n` + (text.length > maxChars ? text.slice(0, maxChars) + `\n…[truncated ${text.length - maxChars} chars]` : text);
}

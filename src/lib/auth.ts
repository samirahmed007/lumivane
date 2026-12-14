/**
 * The authentication of a custom provider.
 *
 * Every provider wants the key in a slightly different way. These helpers
 * clean the key and know the usual ways of sending it — so a custom provider
 * works no matter which of them the provider expects.
 */
import type { Provider } from "./types";

/**
 * The key in the shape a provider expects it.
 *
 * A key is often copied from a dashboard that shows it as "Bearer sk-…", with
 * quotes around it or with a line break in it. Such a key is rejected by every
 * provider — the rubbish around it is removed here.
 */
export function normalizeApiKey(raw: string | undefined | null): string {
  let s = String(raw == null ? "" : raw).trim();
  if (!s) return "";
  // quotes around the key
  s = s.replace(/^["'`]+|["'`]+$/g, "").trim();
  // a known scheme in front of the key ("Bearer sk-…", "Token sk-…")
  s = s.replace(/^(bearer|token|basic|apikey|api-key|x-api-key)\s+/i, "").trim();
  // a known name in front of the key ("api_key=sk-…", "token: sk-…")
  s = s.replace(/^(api[_-]?key|access[_-]?token|key|token)\s*[:=]\s*/i, "").trim();
  // line breaks inside the key
  s = s.replace(/\s+/g, "");
  return s;
}

/** One way of sending the key. */
export interface AuthStyle {
  /** The header that carries the key (empty = the key goes into the URL). */
  header: string;
  /** What is written in front of the key. */
  prefix: string;
  /** The name of the query parameter (when the key goes into the URL). */
  query?: string;
  label: string;
}

/** The ways a key can be sent — they are tried one after the other. */
export const AUTH_STYLES: AuthStyle[] = [
  { header: "Authorization", prefix: "Bearer ", label: "Authorization: Bearer" },
  { header: "x-api-key", prefix: "", label: "x-api-key" },
  { header: "api-key", prefix: "", label: "api-key" },
  { header: "Authorization", prefix: "", label: "Authorization (raw key)" },
  { header: "", prefix: "", query: "api_key", label: "?api_key=" },
  { header: "", prefix: "", query: "key", label: "?key=" },
];

/** The style of a provider — the one it was configured with, or the default. */
export function authStyleOf(p: Provider): AuthStyle {
  if (p.authQuery) return { header: "", prefix: "", query: p.authQuery, label: `?${p.authQuery}=` };
  if (p.authHeader || p.authPrefix) {
    return { header: p.authHeader || "Authorization", prefix: p.authPrefix ?? "", label: `${p.authHeader || "Authorization"}: ${p.authPrefix || "(raw)"}` };
  }
  return AUTH_STYLES[0];
}

/** The headers of one style. */
export function headersForStyle(p: Provider, style: AuthStyle): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json", ...(p.headers || {}) };
  const key = normalizeApiKey(p.apiKey);
  if (style.header) {
    if (key) h[style.header] = style.prefix + key;
    else if (p.keyOptional) h[style.header] = "Bearer unused";
  }
  return h;
}

/** The URL of a request when the key goes into the query string. */
export function urlForStyle(p: Provider, path: string, style: AuthStyle): string {
  const url = /^https?:\/\//.test(path) ? path : `${p.baseUrl.replace(/\/+$/, "")}${path.startsWith("/") || !path ? path : "/" + path}`;
  if (!style.query) return url;
  const key = normalizeApiKey(p.apiKey);
  if (!key) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}${style.query}=${encodeURIComponent(key)}`;
}

/** The styles that are tried for a provider — the configured one comes first. */
export function stylesFor(p: Provider): AuthStyle[] {
  const first = authStyleOf(p);
  if (!p.apiKey) return [first];
  return [first, ...AUTH_STYLES.filter((s) => s.label !== first.label)];
}

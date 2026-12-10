import { NextResponse, type NextRequest } from "next/server";

/**
 * Preview helper: assets requested by a page that lives under /api/proxy/<port>/ (workspace dev server preview)
 * with root-absolute URLs (e.g. /_next/static/...) are transparently routed to that dev server.
 */
export function proxy(req: NextRequest) {
  const ref = req.headers.get("referer") || "";
  const m = /\/api\/proxy\/(\d{4,5})(?:\/|$|\?)/.exec(ref);
  const p = req.nextUrl.pathname;
  if (m && !p.startsWith("/api/proxy/")) {
    return NextResponse.rewrite(new URL(`/api/proxy/${m[1]}${p}${req.nextUrl.search}`, req.url));
  }
  return gate(req);
}

/* ───────────── Optional access code ───────────── */
// Active only when LUMIVANE_ACCESS_CODE is set at runtime (the published site). Without it nothing changes.
// A visitor unlocks once with POST /api/access and gets a cookie that holds a SHA-256 digest of the code,
// never the code itself. Gateway clients (/v1) authenticate with their own gateway key, which the app checks,
// so requests there that carry a credential are left to the app.
const ACCESS_COOKIE = "lmv_access";
const NO_STORE = { "cache-control": "no-store" };

async function unlockDigest(code: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("lumivane-access:" + code));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function gate(req: NextRequest): Promise<Response> {
  const code = process.env.LUMIVANE_ACCESS_CODE || "";
  if (!code) return NextResponse.next();

  const p = req.nextUrl.pathname;
  if ((p === "/v1" || p.startsWith("/v1/")) && (req.method === "OPTIONS" || req.headers.get("authorization") || req.headers.get("x-api-key"))) {
    return NextResponse.next();
  }

  if (p === "/api/access" && req.method === "POST") {
    const expected = await unlockDigest(code);
    const given = req.headers.get("x-access-code") || "";
    if (!given || (await unlockDigest(given)) !== expected) {
      return Response.json({ ok: false, error: "Wrong access code" }, { status: 401, headers: NO_STORE });
    }
    // Only mark the cookie Secure when the visitor really is on HTTPS (the app itself may sit behind plain HTTP).
    const secure = req.headers.get("x-forwarded-proto") === "https" ? "; Secure" : "";
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        ...NO_STORE,
        "set-cookie": `${ACCESS_COOKIE}=${expected}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`,
      },
    });
  }

  if (req.cookies.get(ACCESS_COOKIE)?.value === (await unlockDigest(code))) return NextResponse.next();

  // Page visits get the unlock screen (HTTP 200, also for plain health probes); data, gateway and asset
  // requests stay locked.
  const wantsPage = (req.method === "GET" || req.method === "HEAD") && !/^\/(api|_next|v1)(\/|$)/.test(p) && !/\.[a-z0-9]{2,8}$/i.test(p);
  if (!wantsPage) return Response.json({ error: "Access code required" }, { status: 401, headers: NO_STORE });
  return new Response(UNLOCK_PAGE, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", ...NO_STORE },
  });
}

/** Self-contained unlock screen: no external fonts, scripts or styles, so it renders before any app asset loads. */
const UNLOCK_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Lumivane — Enter access code</title>
<style>
  :root { color-scheme: dark; --bg: #090a0f; --panel: #10121a; --line: rgba(255, 255, 255, 0.09); --text: #e8eaf0; --muted: #8d95a9; --accent: #8b7cff; --err: #fb7185; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; background: var(--bg); color: var(--text); min-height: 100dvh;
    display: grid; place-items: center; padding: clamp(1rem, 4vw, 2.5rem);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Inter, Roboto, "Noto Sans", sans-serif;
    -webkit-font-smoothing: antialiased;
    background-image:
      radial-gradient(60vw 60vw at 12% -10%, rgba(139, 124, 255, 0.22), transparent 60%),
      radial-gradient(50vw 50vw at 95% 110%, rgba(34, 211, 238, 0.14), transparent 60%);
    background-attachment: fixed;
  }
  .card { width: min(100%, 26rem); background: var(--panel); border: 1px solid var(--line); border-radius: 20px; padding: clamp(1.5rem, 5vw, 2.5rem); box-shadow: 0 24px 60px -12px rgba(0, 0, 0, 0.85); }
  .mark { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; margin-bottom: 1.25rem; background: linear-gradient(120deg, #22d3ee, #8b7cff 55%, #f472b6); color: #fff; }
  .mark svg { width: 24px; height: 24px; }
  h1 { margin: 0 0 0.5rem; font-size: clamp(1.25rem, 4vw, 1.5rem); font-weight: 600; letter-spacing: -0.01em; }
  .lead { margin: 0 0 1.75rem; color: var(--muted); font-size: 0.95rem; line-height: 1.55; }
  label { display: block; margin-bottom: 0.5rem; font-size: 0.82rem; font-weight: 500; color: var(--muted); }
  input {
    width: 100%; height: 2.9rem; padding: 0 0.9rem; border-radius: 10px; font-size: 1rem; color: var(--text);
    background: #0c0e15; border: 1px solid var(--line); outline: none; transition: border-color .15s ease, box-shadow .15s ease;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.04em;
  }
  input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(139, 124, 255, 0.22); }
  button {
    width: 100%; height: 2.9rem; margin-top: 0.9rem; border: 0; border-radius: 10px; cursor: pointer;
    font: inherit; font-size: 0.95rem; font-weight: 600; color: #fff;
    background: linear-gradient(120deg, #22d3ee, #8b7cff 55%, #f472b6); transition: opacity .15s ease, transform .15s ease;
  }
  button:hover { opacity: 0.9; }
  button:active { transform: translateY(1px); }
  button:disabled { opacity: 0.6; cursor: progress; }
  .error { min-height: 1.3rem; margin-top: 0.75rem; font-size: 0.85rem; color: var(--err); text-align: center; }
</style>
</head>
<body>
  <main class="card">
    <div class="mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3"/><path d="M12 18v3"/><path d="M3 12h3"/><path d="M18 12h3"/><path d="M5.6 5.6l2.2 2.2"/><path d="M16.2 16.2l2.2 2.2"/><path d="M5.6 18.4l2.2-2.2"/><path d="M16.2 7.8l2.2-2.2"/><circle cx="12" cy="12" r="3.2"/></svg>
    </div>
    <h1>This site is private</h1>
    <p class="lead">Lumivane is running here, but only people with the access code can open it. Enter the code to continue.</p>
    <form id="unlock" novalidate>
      <label for="code">Access code</label>
      <input id="code" name="code" type="password" autocomplete="current-password" spellcheck="false" autocapitalize="off" autofocus>
      <button id="go" type="submit">Unlock</button>
      <p class="error" id="err" role="alert" aria-live="polite"></p>
    </form>
  </main>
  <script>
    (function () {
      var form = document.getElementById("unlock");
      var input = document.getElementById("code");
      var button = document.getElementById("go");
      var error = document.getElementById("err");
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var value = input.value.trim();
        error.textContent = "";
        if (!value) { error.textContent = "Enter the access code first."; input.focus(); return; }
        button.disabled = true;
        button.textContent = "Checking";
        fetch("/api/access", { method: "POST", headers: { "x-access-code": value } })
          .then(function (response) {
            if (!response.ok) throw new Error("rejected");
            return response.json();
          })
          .then(function () { window.location.reload(); })
          .catch(function () {
            error.textContent = "That code is not correct. Check it and try again.";
            button.disabled = false;
            button.textContent = "Unlock";
            input.select();
          });
      });
    })();
  </script>
</body>
</html>`;

// No matcher: the preview rewrite must see asset requests and the access code must see every route.

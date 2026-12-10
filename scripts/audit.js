(() => {
  // In-page audit: theme state, text contrast, overflow, overlapping buttons, unnamed controls.
  const cv = document.createElement("canvas");
  cv.width = cv.height = 1;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  const col = (c) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = "#000";
    cx.fillStyle = c;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  };
  const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const lum = (c) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const contrast = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const over = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  const bgOf = (el) => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const c = col(getComputedStyle(e).backgroundColor);
      if (c.a > 0.001) {
        stack.push(c);
        if (c.a > 0.999) break;
      }
    }
    let base = stack.pop() || { r: 255, g: 255, b: 255, a: 1 };
    if (base.a < 0.999) base = over(base, { r: 255, g: 255, b: 255, a: 1 });
    while (stack.length) base = over(stack.pop(), base);
    return base;
  };
  const root = document.documentElement;
  const out = {
    url: location.pathname + location.search,
    theme: root.getAttribute("data-theme"),
    mode: root.getAttribute("data-theme-mode"),
    scheme: getComputedStyle(root).colorScheme,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    metaTheme: document.querySelector('meta[name="theme-color"]')?.getAttribute("content") || null,
    viewport: [innerWidth, innerHeight],
    lowContrast: [],
    overflowX: [],
    overlappingButtons: [],
    unnamedButtons: 0,
    toggles: [],
  };
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const txt = n.nodeValue.trim();
    if (!txt) continue;
    const el = n.parentElement;
    if (!el || ["SCRIPT", "STYLE", "NOSCRIPT", "OPTION"].includes(el.tagName)) continue;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const rects = el.getClientRects();
    if (!rects.length) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 600;
    const large = size >= 24 || (bold && size >= 18.66);
    const fg = col(cs.color);
    const bg = bgOf(el);
    const fgc = fg.a < 0.999 ? over(fg, bg) : fg;
    const ratio = contrast(fgc, bg);
    const need = large ? 3 : 4.5;
    if (ratio < need) {
      const key = hex(fgc) + hex(bg) + el.className;
      if (seen.has(key)) continue;
      seen.add(key);
      out.lowContrast.push({ ratio: +ratio.toFixed(2), text: txt.slice(0, 36), tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 110), fg: hex(fgc), bg: hex(bg), size: +size.toFixed(1) });
    }
    if (rects[0].right > innerWidth + 2 && el.closest(".overflow-x-auto,[data-scroll]") === null)
      out.overflowX.push({ text: txt.slice(0, 30), right: Math.round(rects[0].right), cls: String(el.className).slice(0, 80) });
  }
  out.lowContrast.sort((a, b) => a.ratio - b.ratio);
  out.lowContrast = out.lowContrast.slice(0, 70);
  out.docOverflow = document.documentElement.scrollWidth > innerWidth + 1 ? document.documentElement.scrollWidth : 0;
  const btns = [...document.querySelectorAll("button, a[role='button']")].filter((b) => b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  const named = (b) => (b.getAttribute("aria-label") || b.getAttribute("title") || b.textContent.trim() || b.getAttribute("aria-labelledby")) != null && (b.getAttribute("aria-label") || b.getAttribute("title") || b.textContent.trim()) !== "";
  out.unnamedButtons = btns.filter((b) => !named(b)).length;
  const rects = btns.map((b) => ({ b, r: b.getBoundingClientRect() })).filter((x) => x.r.width > 0 && x.r.height > 0);
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i].r, b = rects[j].r;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2 && !rects[i].b.contains(rects[j].b) && !rects[j].b.contains(rects[i].b)) {
        const lab = (x) => (x.b.getAttribute("aria-label") || x.b.getAttribute("title") || x.b.textContent.trim()).slice(0, 30) + " @" + Math.round(x.r.left) + "," + Math.round(x.r.top) + " " + Math.round(x.r.width) + "x" + Math.round(x.r.height);
        out.overlappingButtons.push(lab(rects[i]) + "  <>  " + lab(rects[j]));
      }
    }
  for (const b of btns) {
    const lab = (b.getAttribute("aria-label") || b.getAttribute("title") || "").toLowerCase();
    if (/collapse|expand|show|hide|open|close/.test(lab)) {
      const svg = b.querySelector("svg");
      const cls = svg ? [...svg.classList].filter((c) => c.startsWith("lucide-")).join(",") : "(no icon)";
      const r = b.getBoundingClientRect();
      out.toggles.push(`${lab.slice(0, 34)} | ${cls} | ${Math.round(r.width)}x${Math.round(r.height)} | ${String(b.className).slice(0, 50)}`);
    }
  }
  return JSON.stringify(out);
})()

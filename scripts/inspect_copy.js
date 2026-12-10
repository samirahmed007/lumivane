(() => {
  const btns = [...document.querySelectorAll("button, a[role='button']")].filter((b) => b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  const out = [];
  for (const b of btns) {
    const t = (b.getAttribute("aria-label") || b.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
    if (!/^(Copy|Clear)$/.test(t) && !/base URL/i.test(t)) continue;
    const r = b.getBoundingClientRect();
    const chain = [];
    for (let e = b.parentElement, i = 0; e && i < 6; e = e.parentElement, i++) chain.push(e.tagName.toLowerCase() + (e.className ? "." + String(e.className).split(" ").slice(0, 4).join(".") : ""));
    out.push({ t, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), chain: chain.join(" < ") });
  }
  return JSON.stringify(out);
})()

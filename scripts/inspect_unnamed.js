(() => {
  const btns = [...document.querySelectorAll("button, a[role='button']")].filter((b) => b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  const named = (b) => (b.getAttribute("aria-label") || b.getAttribute("title") || b.textContent.trim()) !== "";
  const out = [];
  for (const b of btns) {
    if (named(b)) continue;
    const r = b.getBoundingClientRect();
    const chain = [];
    for (let e = b.parentElement, i = 0; e && i < 5; e = e.parentElement, i++) chain.push(e.tagName.toLowerCase() + (e.className ? "." + String(e.className).split(" ").slice(0, 5).join(".") : ""));
    out.push({ cls: String(b.className).slice(0, 90), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), html: b.outerHTML.slice(0, 160), chain: chain.join(" < ").slice(0, 200) });
  }
  return JSON.stringify(out);
})()

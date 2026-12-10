(() => {
  const name = (b) => (b.getAttribute("aria-label") || b.getAttribute("title") || b.textContent || "").trim().replace(/\s+/g, " ").slice(0, 34);
  const btns = [...document.querySelectorAll("button, a[role='button'], [role='tab'], [role='menuitem'], [role='switch']")].filter((b) => b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  const seen = new Set();
  const out = [];
  for (const b of btns) {
    const n = name(b);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return JSON.stringify({ count: btns.length, names: out.slice(0, 70) });
})()

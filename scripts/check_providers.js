(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) }; };
  const asides = [...document.querySelectorAll("aside")];
  const hist = asides[asides.length - 1];
  const btn = document.querySelector('button[aria-label="Collapse provider list"], button[aria-label="Expand provider list"]');
  const groups = [...document.querySelectorAll('button[aria-expanded]')].filter((b) => /provider list|free|paid|local|custom/i.test(b.textContent || "")).length;
  const rows = [...document.querySelectorAll('input[type="checkbox"][aria-label^="Select "]')];
  const h2 = document.querySelector("section h2");
  return JSON.stringify({
    vw: innerWidth, asides: asides.map(r), hist: r(hist), btn: btn ? btn.getAttribute("aria-label") : null,
    groupButtons: document.querySelectorAll('aside button[aria-expanded], [role="dialog"] button[aria-expanded]').length,
    rows: rows.length, active: h2 ? h2.textContent : null,
    pageScrollX: document.documentElement.scrollWidth > innerWidth,
  });
})()

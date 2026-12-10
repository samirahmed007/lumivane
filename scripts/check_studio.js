(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
  const txt = (sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent.trim().replace(/\s+/g, " ").slice(0, 90));
  const asides = [...document.querySelectorAll("aside")];
  const main = document.querySelector("nav") || document.querySelector("header");
  const buttons = [...document.querySelectorAll("button[aria-label]")].map((b) => b.getAttribute("aria-label")).filter((l) => /studio controls|history|controls|history/i.test(l));
  const h2 = document.querySelector("section h2");
  return JSON.stringify({
    vw: innerWidth,
    nav: r(main),
    asides: asides.map((a) => ({ ...r(a), label: a.getAttribute("aria-label"), hidden: a.getAttribute("aria-hidden"), text: a.textContent.trim().replace(/\s+/g, " ").slice(0, 40) })),
    panelButtons: buttons,
    panelToggleCount: document.querySelectorAll(".ptoggle, [class*='ptoggle']").length,
    heading: h2 ? h2.textContent : null,
    toolbar: txt("section > div:first-child button").slice(0, 6),
    generate: txt("button.btn-send"),
    tabs: txt(".tabbar").slice(0, 3),
    starters: txt("section .grid button").length,
    pageOverflowX: document.documentElement.scrollWidth > innerWidth,
    bodyTheme: document.documentElement.getAttribute("data-theme"),
  });
})()

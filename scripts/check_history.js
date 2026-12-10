(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) }; };
  const aside = document.querySelector("main aside");
  const nav = document.querySelector("aside");
  const sec = document.querySelector("main section");
  const btn = document.querySelector('button[aria-label="Collapse chat history"], button[aria-label="Expand chat history"]');
  return JSON.stringify({ vw: innerWidth, nav: r(nav), hist: r(aside), sec: r(sec), btn: btn ? { label: btn.getAttribute("aria-label"), rect: r(btn) } : null, histInert: aside ? aside.inert : null, histDisplay: aside ? getComputedStyle(aside).display : null, overlay: !!document.querySelector('.fixed.inset-0.z-\\[60\\]') });
})()

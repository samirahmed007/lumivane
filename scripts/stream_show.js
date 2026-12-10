(async () => {
  // In-page test: while a run is still streaming, "Show" must expand a clipped code block and stay expanded.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const bar = () => document.querySelector('button[title="Expand the code block"], button[title="Collapse the code block"]');
  const log = [];
  const t0 = performance.now();
  const stamp = (m) => log.push(Math.round(performance.now() - t0) + "ms " + m);

  let btn = null;
  for (let i = 0; i < 600 && !btn; i++) {
    btn = bar();
    if (!btn) await sleep(200);
  }
  if (!btn) return JSON.stringify({ ok: false, reason: "no code block with a Show bar appeared within 120 s", log });
  const block = () => btn.closest(".codeblock");
  const body = () => block()?.querySelector(":scope > div.relative.overflow-auto");
  const writing = () => !!block()?.querySelector(".pulse-dot");
  const state = () => {
    const b = body();
    return { expanded: btn.getAttribute("aria-expanded"), label: btn.textContent.trim(), clipped: !b || b.classList.contains("code-fade") || b.style.maxHeight !== "" };
  };

  stamp("bar appeared " + JSON.stringify(state()) + " streaming=" + writing());
  if (!writing()) return JSON.stringify({ ok: false, reason: "the run had already finished before the check", log });

  btn.click();
  await sleep(250);
  const afterShow = state();
  stamp("after Show " + JSON.stringify(afterShow) + " streaming=" + writing());

  await sleep(1500);
  const later = state();
  stamp("1.5 s later " + JSON.stringify(later) + " streaming=" + writing());

  btn = bar();
  btn.click();
  await sleep(250);
  const afterCollapse = state();
  stamp("after Collapse " + JSON.stringify(afterCollapse) + " streaming=" + writing());

  btn = bar();
  btn.click();
  await sleep(250);
  const afterShow2 = state();
  stamp("after Show again " + JSON.stringify(afterShow2) + " streaming=" + writing());

  // wait for the run to finish, then the user's choice must still be in effect
  for (let i = 0; i < 900 && writing(); i++) await sleep(200);
  btn = bar();
  const final = state();
  stamp("run finished " + JSON.stringify(final) + " streaming=" + writing());

  const ok = writing() === false && afterShow.expanded === "true" && !afterShow.clipped && later.expanded === "true" && !later.clipped && afterCollapse.expanded === "false" && afterCollapse.clipped && afterShow2.expanded === "true" && final.expanded === "true" && !final.clipped;
  return JSON.stringify({ ok, afterShow, later, afterCollapse, afterShow2, final, log });
})()

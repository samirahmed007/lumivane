// Started by scripts/media/run_in_page.py, which stores the result of the returned promise on window.
window.__studioRun = async () => {
  // In-page Media Studio test: blank start → real image → video → Extend → sequence → New.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [];
  const t0 = performance.now();
  const stamp = (m) => log.push(Math.round(performance.now() - t0) + "ms " + m);
  const waitFor = async (fn, ms, step = 250) => {
    for (const end = Date.now() + ms; ; ) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(step);
    }
  };
  const vis = (el) => !!el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const name = (b) => (b.getAttribute("aria-label") || b.textContent || "").trim();
  const btn = (re) => [...document.querySelectorAll("button")].filter((b) => vis(b) && re.test(name(b)));
  const setVal = (el, value) => {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const text = () => document.body.innerText;
  const viewerVideo = () => [...document.querySelectorAll("video[controls]")].find((v) => vis(v));
  const checks = {};
  const done = (reason) => ({ ok: !reason, reason, checks, log });

  // The panels can be collapsed from an earlier visit; the test needs both.
  for (const re of [/^Expand studio controls$/, /^Expand history$/]) {
    const b = btn(re)[0];
    if (b) { b.click(); await sleep(400); }
  }
  await waitFor(() => text().includes("New creation"), 10000);
  checks.blankOnOpen = text().includes("What should we make today?") && !viewerVideo();
  stamp("opened on a blank canvas: " + checks.blankOnOpen);
  if (!checks.blankOnOpen) return done("the studio did not open on the blank creation area");

  /* ── image: a real generation with the keyless provider ── */
  btn(/^Image$/)[0].click();
  await sleep(400);
  const picker = () => document.querySelector('button[aria-haspopup="listbox"]');
  checks.imageModel = picker()?.textContent.trim();
  setVal(document.querySelector("textarea.input"), "A red paper lantern glowing on a wooden table at dusk, shallow depth of field");
  await sleep(200);
  btn(/^Generate image$/)[0].click();
  const img = await waitFor(() => {
    const i = document.querySelector('img.fade-up[src*="/api/media/file/"]');
    return i && i.complete && i.naturalWidth > 0 ? i : null;
  }, 90000);
  if (!img) return done("no generated image appeared within 90 s. " + (text().match(/Generation failed[^\n]*\n?[^\n]*/) || [""])[0]);
  checks.image = { src: img.getAttribute("src"), w: img.naturalWidth, h: img.naturalHeight };
  stamp("image rendered: " + checks.image.w + "×" + checks.image.h);

  /* ── video: generation with progress, then the finished clip ── */
  btn(/^Video$/)[0].click();
  await sleep(500);
  checks.videoModel = picker()?.textContent.trim();
  setVal(document.querySelector("textarea.input"), "A slow dolly shot through a neon-lit alley in the rain");
  await sleep(200);
  btn(/^Generate video$/)[0].click();
  checks.videoStartedToast = !!(await waitFor(() => text().includes("Video job started"), 8000));
  checks.videoRenderingState = !!(await waitFor(() => text().includes("Rendering video…"), 8000));
  // The app polls the provider every 5 s and the page refreshes the job every 4 s, so the reported
  // 40 % reach the screen within about 10 s.
  let pct = null;
  for (const end = Date.now() + 14000; Date.now() < end && pct === null; ) {
    const m = /(\d+)% · runs in the background/.exec(text());
    if (m && Number(m[1]) >= 20) pct = Number(m[1]);
    else await sleep(300);
  }
  checks.videoProgress = pct;
  const v1 = await waitFor(viewerVideo, 45000);
  if (!v1) return done("the generated video did not finish within 45 s. " + (text().match(/Generation failed[^\n]*\n?[^\n]*/) || [""])[0]);
  const idOf = (v) => (/\/api\/media\/file\/(vid_\w+)/.exec(v.getAttribute("src")) || [])[1];
  const id1 = idOf(v1);
  await waitFor(() => v1.readyState >= 1, 15000);
  checks.video1 = { id: id1, duration: Math.round(v1.duration * 100) / 100, w: v1.videoWidth, h: v1.videoHeight };
  checks.extendButton = btn(/^Extend video$/).length;
  stamp("video finished: " + JSON.stringify(checks.video1));

  /* ── Extend: last frame → start frame → linked extension ── */
  btn(/^Extend video$/)[0].click();
  checks.extendToast = !!(await waitFor(() => text().includes("Last frame captured"), 20000));
  if (!checks.extendToast) return done("the last frame was not captured. " + (text().match(/Could not capture[^\n]*/) || [""])[0]);
  const ta = document.querySelector("textarea.input");
  checks.extendPromptPrefix = ta.value.slice(0, 34);
  checks.extendPanel = text().includes("Extending clip") && text().includes("becomes the first frame of the new one");
  checks.extendExtraLengthPressed = btn(/^\+\d+s$/).filter((b) => b.getAttribute("aria-pressed") === "true").map(name);
  checks.extendStartFrameStrip = /start frame \(extending clip\)/i.test(text());
  stamp("extend mode on: prompt " + JSON.stringify(checks.extendPromptPrefix));
  await sleep(300);
  btn(/^Generate extension$/)[0].click();
  checks.extensionToast = !!(await waitFor(() => text().includes("Extension started"), 8000));
  const v2 = await waitFor(() => {
    const v = viewerVideo();
    return v && idOf(v) && idOf(v) !== id1 ? v : null;
  }, 60000);
  if (!v2) return done("the extension did not finish within 60 s. " + (text().match(/Generation failed[^\n]*\n?[^\n]*/) || [""])[0]);
  const id2 = idOf(v2);
  await sleep(800);
  checks.extension = { id: id2, part: (text().match(/Part \d+ of \d+ in this sequence/) || [])[0] || null, parts: btn(/^(Original|Part \d+)/).map(name) };
  checks.extendModeCleared = !text().includes("Extending clip");
  stamp("extension finished: " + JSON.stringify(checks.extension));
  // The sequence player is checked by the caller with a real click: browsers only allow autoplay
  // after a user interaction, and the clicks of this script do not count as one.

  /* ── New leaves extend mode and returns to the blank canvas ── */
  btn(/^Extend video$/)[0].click();
  await waitFor(() => text().includes("Last frame captured"), 20000);
  checks.extendModeBeforeNew = /extending clip/i.test(text());
  btn(/^New creation$/)[0].click();
  await sleep(300);
  checks.newIsBlank = text().includes("What should we make today?") && !viewerVideo();
  checks.newLeavesExtendMode = !/extending clip/i.test(text());
  stamp("New creation → blank: " + checks.newIsBlank + ", extend mode left: " + checks.newLeavesExtendMode);
  return { ok: true, checks, log, ids: { video: id1, extension: id2, image: checks.image.src } };
};

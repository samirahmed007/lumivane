"use client";
import { Armchair, ArrowLeft, Building2, Clapperboard, Coffee, Columns2, Copy, ChevronsLeftRight, Dices, Download, FastForward, Film, Grid2x2, Heart, Image as ImageIcon, ImagePlus, ListVideo, Loader2, Maximize2, Minimize2, Mountain, Orbit, Palette, Play, Plus, RefreshCw, Repeat2, Search, SlidersHorizontal, Sparkles, Star, Trash2, Video, Wind, Wand2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type RefObject } from "react";
import { api, copyText, cx, downloadBlob, timeAgo, toast, useApi, useIsMobile, useLocal, useResize } from "@/lib/client";
import type { MediaItem } from "@/lib/types";
import { ModelPicker, useModels } from "../ModelPicker";
import { Chevron, PanelButton, Spinner, Tabs, Field } from "../ui";
import Link from "next/link";

const ASPECTS: Record<string, [number, number]> = { "1:1": [1024, 1024], "16:9": [1280, 720], "9:16": [720, 1280], "4:3": [1152, 864], "3:4": [864, 1152], "3:2": [1216, 832] };
const VIDEO_ASPECTS = ["16:9", "9:16", "1:1", "4:3", "3:4"];
const STYLES = ["none", "photorealistic", "cinematic", "anime", "3D render", "watercolor", "pixel art", "minimal flat", "neon cyberpunk", "oil painting", "studio product shot"];

async function toDataUrl(file: File, maxDim = 1600): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("video/")) return await videoFrame(url);
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const k = Math.min(1, maxDim / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.92);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
/** The last frame of a clip, drawn to a canvas so it can start the next one. */
function videoFrame(src: string): Promise<string> {
  return new Promise((res, rej) => {
    const v = document.createElement("video");
    const timer = setTimeout(() => rej(new Error("The video took too long to load")), 15000);
    const done = () => clearTimeout(timer);
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.preload = "auto";
    v.src = src;
    v.onloadedmetadata = () => {
      v.currentTime = Math.max(0, (v.duration || 1) - 0.08);
    };
    v.onseeked = () => {
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d")!.drawImage(v, 0, 0);
      done();
      res(c.toDataURL("image/jpeg", 0.92));
    };
    v.onerror = () => {
      done();
      rej(new Error("The browser could not decode this video"));
    };
  });
}
async function urlToDataUrl(url: string): Promise<string> {
  const b = await (await fetch(url)).blob();
  return new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.readAsDataURL(b);
  });
}

type IconType = ComponentType<{ className?: string }>;

function RefStrip({ items, onRemove, onAdd, multiple, label, hint, pickerRef }: { items: string[]; onRemove: (i: number) => void; onAdd: (f: File[]) => void; multiple?: boolean; label: string; hint: string; pickerRef?: RefObject<HTMLInputElement | null> }) {
  const inp = useRef<HTMLInputElement | null>(null);
  const [drag, setDrag] = useState(false);
  return (
    <Field label={label} hint={hint}>
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); onAdd([...e.dataTransfer.files]); }} onPaste={(e) => onAdd([...e.clipboardData.files])} className={cx("flex flex-wrap gap-2 p-2 rounded-xl bg-[var(--surface)] ring-1 ring-dashed transition", drag ? "ring-violet-400" : "ring-[var(--border-strong)]")}>
        {items.map((s, i) => (
          <div key={i} className="relative size-16 rounded-lg overflow-hidden group ring-1 ring-[var(--border)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s} alt={`${label} ${i + 1}`} className="size-full object-cover" />
            <button type="button" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} title="Remove" className="absolute top-0.5 right-0.5 size-5 rounded-full bg-black/70 grid place-items-center text-[#fff] opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => onRemove(i)}><X className="size-3" /></button>
          </div>
        ))}
        {(multiple || !items.length) && (
          <button type="button" onClick={() => inp.current?.click()} title={`Add ${label.toLowerCase()}`} className="size-16 rounded-lg grid place-items-center bg-[var(--surface)] ring-1 ring-[var(--border)] hover:ring-violet-400/60 text-slate-400 hover:text-[var(--text)] transition">
            <ImagePlus className="size-5" />
          </button>
        )}
        <input
          ref={(el) => {
            inp.current = el;
            if (pickerRef) pickerRef.current = el;
          }}
          hidden
          type="file"
          accept="image/*,video/*"
          multiple={multiple}
          onChange={(e) => {
            onAdd([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
      </div>
    </Field>
  );
}

const PRESETS: { id: string; name: string; kind: "image" | "video"; text: string }[] = [
  { id: "cine", name: "Cinematic still", kind: "image", text: "{S}, cinematic film still, anamorphic 50mm lens, volumetric rim light, shallow depth of field, subtle film grain, teal & orange grade, highly detailed" },
  { id: "portrait", name: "Studio portrait", kind: "image", text: "{S}, studio portrait, soft key light with rim light, 85mm lens, clean background, natural skin texture, editorial photography" },
  { id: "product", name: "Product shot", kind: "image", text: "{S}, premium product photography, seamless studio backdrop, three-point lighting, crisp reflections, 4k commercial advertisement" },
  { id: "anime", name: "Anime key visual", kind: "image", text: "{S}, anime key visual, vibrant cel shading, dramatic backlight, intricate line art, painterly background, crisp composition" },
  { id: "arch", name: "Architecture", kind: "image", text: "{S}, architectural visualization, golden hour light, wide angle 24mm, ultra detailed materials, people for scale, photoreal render" },
  { id: "iso", name: "Isometric 3D", kind: "image", text: "{S}, isometric 3D illustration, soft clay render, pastel palette, clean background, playful miniature diorama, high detail" },
  { id: "poster", name: "Poster / graphic", kind: "image", text: "{S}, bold graphic poster design, strong silhouette, limited two-colour palette, geometric shapes, print quality" },
  { id: "concept", name: "Matte painting", kind: "image", text: "{S}, epic fantasy matte painting, dramatic sky, layered depth, painterly brushwork, concept art, widescreen" },
  { id: "dolly", name: "Cinematic dolly", kind: "video", text: "{S}, slow cinematic dolly-in, shallow depth of field, natural light, smooth camera motion, 24fps" },
  { id: "orbit", name: "Orbit shot", kind: "video", text: "{S}, smooth 360 orbit around the subject, studio lighting, consistent motion, high frame rate" },
  { id: "drone", name: "Drone flyover", kind: "video", text: "{S}, sweeping drone flyover, golden light, gentle parallax, vast landscape, cinematic" },
  { id: "animepan", name: "Anime pan", kind: "video", text: "{S}, anime scene, slow pan across the frame, parallax layers, wind in the leaves, vibrant lighting" },
];
const applyPreset = (tpl: string, subject: string) => tpl.replace("{S}", subject.trim() || "a beautiful scene").replace(/\s+/g, " ").trim();

/* Starter ideas shown on the blank canvas. */
const STARTERS: Record<"image" | "video", { icon: IconType; text: string }[]> = {
  image: [
    { icon: Building2, text: "A neon-lit cyberpunk skyline in the rain, cinematic" },
    { icon: Coffee, text: "Studio product shot of a matte black espresso machine" },
    { icon: Palette, text: "Anime key visual of a girl with a paper umbrella" },
    { icon: Armchair, text: "Isometric 3D miniature diorama of a cosy book café" },
  ],
  video: [
    { icon: Clapperboard, text: "Slow dolly-in through a rainy neon alley" },
    { icon: Mountain, text: "Drone flyover of misty mountain peaks at sunrise" },
    { icon: Orbit, text: "Smooth 360° orbit around a glass perfume bottle" },
    { icon: Wind, text: "Anime scene: wind in the trees, slow pan" },
  ],
};

/** Live preview of the output frame: its proportions follow the selected aspect ratio. */
function FramePreview({ aspect, mode, secs, res }: { aspect: string; mode: "image" | "video"; secs: number; res: string }) {
  const [w, h] = ASPECTS[aspect] || ASPECTS["1:1"];
  const k = 92 / Math.max(w, h);
  const Icon = mode === "image" ? ImageIcon : Film;
  return (
    <div className="flex flex-col items-center gap-2.5 shrink-0">
      <div className="grid place-items-center size-[124px] rounded-[22px] bg-[var(--inset)] ring-1 ring-[var(--border)]">
        <div className="relative grid place-items-center rounded-[10px] bg-gradient-to-br from-violet-500/35 via-violet-500/10 to-cyan-400/35 ring-1 ring-violet-400/50 shadow-[0_12px_34px_-16px_rgba(109,90,245,.75)] transition-all duration-300 ease-out" style={{ width: Math.round(w * k), height: Math.round(h * k) }}>
          <Icon className="size-5 text-violet-300" strokeWidth={1.8} />
          {mode === "video" && <span className="absolute right-1 bottom-1 rounded-md bg-black/60 px-1 py-px text-[9px] font-semibold text-[#fff]">{secs}s</span>}
        </div>
      </div>
      <div className="text-center leading-tight">
        <div className="text-xs font-semibold">{aspect}{mode === "image" ? ` · ${w}×${h}` : ` · ${res}`}</div>
        <div className="text-[10.5px] text-slate-500">{mode === "image" ? "output frame" : `${secs} seconds per clip`}</div>
      </div>
    </div>
  );
}

/** Plays an extend chain (original clip and every extension) back to back in one player. */
function SequencePlayer({ parts, onExit }: { parts: MediaItem[]; onExit: () => void }) {
  const [i, setI] = useState(0);
  const last = i === parts.length - 1;
  return (
    <div className="relative h-full w-full grid place-items-center">
      <video key={parts[i].id} src={`/api/media/file/${parts[i].id}`} controls autoPlay playsInline className="max-w-full max-h-full rounded-2xl shadow-2xl" onEnded={() => { if (!last) setI(i + 1); }} />
      <div className="absolute left-3 right-3 top-3 flex items-center gap-2 pointer-events-none">
        <span className="badge badge-acc"><ListVideo className="size-3" /> Sequence · part {i + 1} of {parts.length}</span>
        <button type="button" className="btn btn-sm ml-auto pointer-events-auto" onClick={onExit}><X className="size-3.5" /> Exit sequence</button>
      </div>
    </div>
  );
}

export default function Studio() {
  const mobile = useIsMobile();
  const [mode, setMode] = useLocal<"image" | "video">("studio-mode", "image");
  const [ctlOpen, setCtlOpen] = useLocal("studio-ctl", true);
  const [galOpen, setGalOpen] = useLocal("studio-gal", true);
  const [cw, setCw] = useLocal("studio-ctl-w", 340);
  const [gw, setGw] = useLocal("studio-gal-w", 270);
  const { onDown: dCtl, active: aCtl } = useResize("x", cw, setCw, 280, 420);
  const { onDown: dGal, active: aGal } = useResize("x", gw, setGw, 220, 340, true);
  const [advanced, setAdvanced] = useLocal("studio-advanced", false);
  const media = useApi<MediaItem[]>("/media");
  const items = useMemo(() => media.data ?? [], [media.data]);
  /* Always opens on a blank creation: nothing is selected until the user picks a result. */
  const [sel, setSel] = useState<string | null>(null);
  const [imgRef, setImgRef] = useLocal("studio-img-model", "");
  const [vidRef, setVidRef] = useLocal("studio-vid-model", "");
  const [prompt, setPrompt] = useState("");
  const [neg, setNeg] = useState("");
  const [aspect, setAspect] = useState("1:1");
  const [n, setN] = useState(1);
  const [seed, setSeed] = useState("");
  const [style, setStyle] = useState("none");
  const [quality, setQuality] = useState("");
  const [refs, setRefs] = useState<string[]>([]);
  const [secs, setSecs] = useState(5);
  const [res, setRes] = useState("720p");
  const [start, setStart] = useState<string | null>(null);
  const [extend, setExtend] = useState<MediaItem | null>(null);
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendSecs, setExtendSecs] = useState(5);
  const [busy, setBusy] = useState(false);
  const [enh, setEnh] = useState(false);
  const [filter, setFilter] = useState<"all" | "image" | "video" | "fav">("all");
  const [q, setQ] = useState("");
  const [presetOpen, setPresetOpen] = useState(false);
  const [variations, setVariations] = useState<string[] | null>(null);
  const [compareWith, setCompareWith] = useState<MediaItem | null>(null);
  const [cmpPos, setCmpPos] = useState(50);
  const [cmpPick, setCmpPick] = useState(false);
  const [seq, setSeq] = useState(false);
  /* Which item is waiting for a second click to be deleted (null = none). */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  /* The asset shown in the full-screen viewer (null = the viewer is closed). */
  const [full, setFull] = useState<MediaItem | null>(null);
  const [nativeFs, setNativeFs] = useState(false);
  const fsRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [lockSeed, setLockSeed] = useLocal("studio-lock-seed", false);
  const refPicker = useRef<HTMLInputElement | null>(null);
  const startPicker = useRef<HTMLInputElement | null>(null);

  const running = items.filter((i) => i.status === "running" || i.status === "queued").length;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => media.reload(true), 4000);
    return () => clearInterval(t);
  }, [running, media]);

  /* Full-screen viewer: ESC closes it, the browser's own full screen is mirrored. */
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // While the browser is in its own full-screen mode ESC leaves that mode first.
      if (document.fullscreenElement) return;
      setFull(null);
    };
    const onFs = () => setNativeFs(!!document.fullscreenElement);
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [full]);

  const openFull = (it: MediaItem) => setFull(it);
  /* Download an asset: the server sends it as an attachment with a readable name. */
  const downloadItem = useCallback((it: MediaItem) => {
    if (!it.file) return;
    const a = document.createElement("a");
    a.href = `/api/media/file/${it.id}?download=1`;
    a.download = `${(it.prompt || it.file || it.id).replace(/[^\w.-]+/g, "-").slice(0, 48)}-${it.id}${it.file.match(/\.[a-z0-9]+$/i)?.[0] || ""}`;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, []);
  const toggleNativeFull = async () => {
    const el = fsRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      toast("This browser does not allow full screen here", "info");
    }
  };

  /* Model catalogues: only enabled providers' capable models are listed. */
  const imageModels = useModels("image");
  const videoModels = useModels("video");
  useEffect(() => {
    const pick = (list: { ref: string }[] | undefined, cur: string, set: (v: string) => void) => {
      if (!list?.length) return;
      if (cur && list.some((m) => m.ref === cur)) return;
      set(list[0].ref);
    };
    pick(imageModels.data?.items, imgRef, setImgRef);
    pick(videoModels.data?.items, vidRef, setVidRef);
  }, [imageModels.data, videoModels.data, imgRef, vidRef, setImgRef, setVidRef]);

  const gallery = useMemo(() => items.filter((i) => (filter === "all" || (filter === "fav" ? i.favorite : i.kind === filter)) && (!q || i.prompt.toLowerCase().includes(q.toLowerCase()))), [items, filter, q]);
  const cur = items.find((i) => i.id === sel) || null;
  const ref = mode === "image" ? imgRef : vidRef;
  const split = (r: string) => { const i = r.indexOf("::"); return i > 0 ? { providerId: r.slice(0, i), modelId: r.slice(i + 2) } : null; };
  /* Video only supports some ratios; an image-only ratio falls back to 16:9 in video mode. */
  const effAspect = mode === "video" && !VIDEO_ASPECTS.includes(aspect) ? "16:9" : aspect;

  /* The extend chain of the selected clip: the original, every step down to it, and what was continued from it. */
  const chain = useMemo(() => {
    if (!cur || cur.kind !== "video") return [] as MediaItem[];
    const up: MediaItem[] = [];
    let p = cur.extendedFrom ? items.find((i) => i.id === cur.extendedFrom) : undefined;
    while (p && up.length < 12) {
      up.unshift(p);
      const parentId = p.extendedFrom;
      p = parentId ? items.find((i) => i.id === parentId) : undefined;
    }
    const down: MediaItem[] = [];
    let nx = items.find((i) => i.extendedFrom === cur.id);
    while (nx && down.length < 12) {
      down.push(nx);
      const childOf = nx.id;
      nx = items.find((i) => i.extendedFrom === childOf);
    }
    return [...up, cur, ...down].filter((i) => i.status === "done" && i.file);
  }, [cur, items]);
  const partNo = chain.findIndex((c) => c.id === cur?.id) + 1;

  const addRefs = useCallback(async (files: File[], single = false) => {
    const out: string[] = [];
    for (const f of files) if (f.type.startsWith("image/") || f.type.startsWith("video/")) out.push(await toDataUrl(f));
    if (!out.length) return;
    if (single) {
      setStart(out[0]);
      if (files[0].type.startsWith("video/")) toast("Last frame of the video captured as the start frame", "info");
    } else setRefs((r) => [...r, ...out].slice(0, 6));
  }, []);

  const newCreation = () => {
    setSel(null);
    setCompareWith(null);
    setVariations(null);
    setSeq(false);
    setCmpPick(false);
    setConfirmId(null);
    // A new creation no longer continues an earlier clip (a start frame set by hand stays available).
    setExtend(null);
    setExtendOpen(false);
  };

  const enhance = async () => {
    if (!prompt.trim()) return;
    setEnh(true);
    try {
      setPrompt((await api<{ prompt: string }>("/media/enhance", { method: "POST", body: { prompt, kind: mode } })).prompt);
    } catch (e) {
      toast(`The prompt could not be improved: ${(e as Error)?.message || e}`, "err");
    }
    setEnh(false);
  };

  const generate = async (override?: Partial<{ seed: number; n: number; prompt: string }>) => {
    const m = split(ref);
    if (!m) return toast(`Pick a ${mode} model first (enable one in Providers)`, "err");
    const p = override?.prompt ?? prompt;
    if (!p.trim()) return toast("Write a prompt first", "err");
    const curSeed = cur?.params?.seed as number | undefined;
    const effSeed = override?.seed ?? (seed ? Number(seed) : lockSeed && curSeed != null ? curSeed : undefined);
    setBusy(true);
    try {
      if (mode === "image") {
        const [w, h] = ASPECTS[effAspect];
        const r = await api<MediaItem[]>("/media/image", { method: "POST", body: { ...m, prompt: p, negative: neg || undefined, width: w, height: h, n: override?.n ?? n, seed: effSeed, style, quality: quality || undefined, refs: refs.length ? refs : undefined } });
        await media.reload(true);
        setSel(r[0]?.id || null);
        if ((override?.n ?? n) > 1) toast("Queued — each image renders in the background, paced by the provider", "info");
      } else {
        const r = await api<MediaItem>("/media/video", { method: "POST", body: { ...m, prompt: p, negative: neg || undefined, seconds: secs, aspect: effAspect, resolution: res, seed: seed ? Number(seed) : undefined, image: start || undefined, extendedFrom: extend?.id } });
        await media.reload(true);
        setSel(r.id);
        toast(extend ? "Extension started — it keeps rendering in the background" : "Video job started — it keeps rendering in the background", "info");
        setExtend(null);
        setExtendOpen(false);
      }
      setSeq(false);
      setCompareWith(null);
    } catch (e) {
      toast(`The generation failed: ${(e as Error)?.message || e}`, "err");
    }
    setBusy(false);
  };

  const animate = async (it: MediaItem) => {
    try {
      setStart(await urlToDataUrl(`/api/media/file/${it.id}`));
      setMode("video");
      setPrompt(it.prompt);
      setExtend(null);
      setExtendOpen(false);
      toast("Image loaded as the video start frame");
    } catch {
      toast("Could not load that image as a start frame", "err");
    }
  };
  const asReference = async (it: MediaItem) => {
    if (refs.length >= 6) return toast("Up to 6 reference images — remove one first", "info");
    try {
      const d = await urlToDataUrl(`/api/media/file/${it.id}`);
      setRefs((r) => [...r, d].slice(0, 6));
      setMode("image");
      toast("Added as a reference image");
    } catch {
      toast("Could not load that image as a reference", "err");
    }
  };
  /* Extend: the last frame of a finished clip becomes the first frame of the next one. */
  const doExtend = async (it: MediaItem) => {
    try {
      const frame = await videoFrame(`/api/media/file/${it.id}`);
      setStart(frame);
      setExtend(it);
      setMode("video");
      setPrompt(`Continue the scene seamlessly: ${it.prompt}`);
      setSecs((it.params.seconds as number) || 5);
      setAspect(VIDEO_ASPECTS.includes(it.params.aspect as string) ? (it.params.aspect as string) : "16:9");
      setExtendSecs((it.params.seconds as number) || 5);
      setExtendOpen(false);
      setCtlOpen(true);
      toast("Last frame captured — describe what happens next, then generate the extension", "info");
    } catch (e) {
      toast("Could not capture the last frame: " + (e as Error).message, "err");
    }
  };
  const openExtendPicker = () => {
    setExtendOpen(true);
    setMode("video");
    setCtlOpen(true);
  };
  const del = async (it: MediaItem) => {
    setConfirmId(null);
    await api(`/media/${it.id}`, { method: "DELETE" });
    if (sel === it.id) newCreation();
    media.reload(true);
    toast("Creation deleted", "info");
  };
  /* Delete asks for a second click, so one mis-click never destroys a render. */
  const askDelete = (it: MediaItem) => {
    if (confirmId === it.id) {
      void del(it);
      return;
    }
    setConfirmId(it.id);
    setTimeout(() => setConfirmId((c) => (c === it.id ? null : c)), 4000);
  };
  /* Export every finished asset as one zip. It is a download, so it goes through fetch rather than a page link. */
  const exportAll = async () => {
    setExporting(true);
    try {
      const r = await fetch("/api/media/download-all");
      if (!r.ok) throw new Error(`Export failed (${r.status})`);
      downloadBlob(`lumivane-media-${new Date().toISOString().slice(0, 10)}.zip`, await r.blob(), "application/zip");
      toast("Export ready — check your downloads");
    } catch {
      toast("Export failed", "err");
    }
    setExporting(false);
  };
  const fav = async (it: MediaItem) => {
    await api(`/media/${it.id}`, { method: "PUT", body: { favorite: !it.favorite } });
    media.reload(true);
  };

  /* ── variations: same prompt, new seeds ── */
  const makeVariations = async (it: MediaItem, count = 4) => {
    setBusy(true);
    try {
      const baseSeed = (it.params?.seed as number) ?? Math.floor(Math.random() * 1e9);
      const r = await api<MediaItem[]>("/media/image", {
        method: "POST",
        body: {
          providerId: it.providerId,
          modelId: it.modelId,
          prompt: it.prompt,
          negative: it.negative || undefined,
          width: (it.params?.width as number) || 1024,
          height: (it.params?.height as number) || 1024,
          n: count,
          seed: baseSeed,
          style: (it.params?.style as string) || "none",
        },
      });
      setVariations(r.map((v) => v.id));
      await media.reload(true);
      toast(`${r.length} variations queued — they appear as they render`, "info");
    } catch {
      /* logged */
    }
    setBusy(false);
  };

  /* ── compare: A/B slider between the current image and one the user picks ── */
  const startCompare = () => {
    setCmpPick(true);
    setGalOpen(true);
    toast("Pick a second image in the history to compare with", "info");
  };
  const openItem = (it: MediaItem) => {
    if (cmpPick) {
      if (it.kind !== "image" || it.status !== "done" || it.id === cur?.id) return toast("Pick a finished image other than the current one", "info");
      setCompareWith(it);
      setCmpPos(50);
      setCmpPick(false);
      toast("Drag the divider to compare the two images", "info");
      return;
    }
    setSeq(false);
    setConfirmId(null);
    setSel(it.id);
  };
  const cmpDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const move = (ev: PointerEvent | React.PointerEvent) => setCmpPos(Math.max(0, Math.min(100, ((ev.clientX - box.left) / box.width) * 100)));
    move(e);
    const up = () => { window.removeEventListener("pointermove", move as EventListener); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move as EventListener);
    window.addEventListener("pointerup", up);
  };

  const chip = (on: boolean) => cx("h-8 px-3 rounded-lg text-xs font-medium ring-1 transition", on ? "bg-violet-500/25 text-[color:var(--on-tint)] ring-violet-400/60" : "bg-[var(--surface)] text-slate-400 hover:text-[var(--text)] ring-[var(--border)]");

  const Controls = (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="p-4 space-y-5">
        <div className="space-y-1.5">
          <label className="lbl">{mode === "image" ? "Image" : "Video"} model</label>
          <ModelPicker kind={mode} value={ref} includeAuto={false} includeCombos={false} onChange={(r) => (mode === "image" ? setImgRef(r) : setVidRef(r))} className="w-full [&>button]:w-full [&>button]:justify-start" />
          {!ref && <div className="text-[11px] text-amber-300">No model selected. <Link href="/providers" className="underline">Enable a {mode}-capable provider</Link> (e.g. Pollinations for images).</div>}
        </div>
        <Field label="Prompt" hint={prompt.length ? `${prompt.length} characters` : undefined}>
          <div className="relative">
            <textarea className="input min-h-[120px] !pr-10" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={mode === "image" ? "A misty mountain village at dawn, cinematic lighting…" : "A slow dolly shot through a neon-lit alley in the rain…"} />
            <div className="absolute right-2 top-2 flex flex-col gap-1">
              <button type="button" className="btn btn-ghost btn-sm btn-icon" title="Prompt library" aria-label="Prompt library" aria-expanded={presetOpen} onClick={() => setPresetOpen((v) => !v)}><Sparkles className="size-3.5 text-cyan-300" /></button>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" title="Enhance prompt with AI" aria-label="Enhance prompt with AI" onClick={enhance} disabled={enh || !prompt.trim()}>{enh ? <Spinner className="size-3.5" /> : <Wand2 className="size-3.5 text-violet-300" />}</button>
              {prompt && <button type="button" className="btn btn-ghost btn-sm btn-icon" title="Clear prompt" aria-label="Clear prompt" onClick={() => setPrompt("")}><X className="size-3.5" /></button>}
            </div>
          </div>
          {presetOpen && (
            <div className="mt-2 card2 p-2 fade-up">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 px-1 mb-1.5">Prompt library</div>
              <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-auto">
                {PRESETS.filter((p) => p.kind === mode).map((p) => (
                  <button key={p.id} type="button" title={p.text} onClick={() => { setPrompt(applyPreset(p.text, prompt)); setPresetOpen(false); }} className="text-left px-2 py-1.5 rounded-lg bg-[var(--surface)] hover:bg-violet-500/20 text-[11.5px] text-slate-300 transition truncate">{p.name}</button>
                ))}
              </div>
              <div className="text-[10px] text-slate-500 mt-1.5 px-1">Your current text becomes the subject of the template.</div>
            </div>
          )}
        </Field>
        <Field label="Aspect ratio">
          <div className="flex flex-wrap gap-1.5">{Object.keys(ASPECTS).filter((a) => mode === "image" || VIDEO_ASPECTS.includes(a)).map((a) => <button key={a} type="button" aria-pressed={effAspect === a} onClick={() => setAspect(a)} className={chip(effAspect === a)}>{a}</button>)}</div>
        </Field>
        {mode === "image" ? (
          <>
            <Field label="Style">
              <div className="flex flex-wrap gap-1.5">{STYLES.map((s) => <button key={s} type="button" aria-pressed={style === s} onClick={() => setStyle(s)} className={cx("px-2.5 h-7 rounded-lg text-[11px] ring-1 transition", style === s ? "bg-cyan-400/20 text-cyan-100 ring-cyan-300/50" : "bg-[var(--surface)] text-slate-400 hover:text-[var(--text)] ring-[var(--border)]")}>{s}</button>)}</div>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Images">
                <div className="flex gap-1">{[1, 2, 3, 4].map((k) => <button key={k} type="button" aria-pressed={n === k} onClick={() => setN(k)} className={cx("flex-1 h-9 rounded-lg text-sm ring-1 transition", n === k ? "bg-violet-500/25 text-[color:var(--on-tint)] ring-violet-400/60" : "bg-[var(--surface)] text-slate-400 ring-[var(--border)]")}>{k}</button>)}</div>
                {n > 1 && <div className="text-[10.5px] text-slate-500 mt-1.5">Batches render in the background — free providers are paced automatically (about 1 image / 45 s). You can leave this page.</div>}
              </Field>
              <Field label="Quality"><select className="input" value={quality} onChange={(e) => setQuality(e.target.value)}><option value="">auto</option><option>standard</option><option>hd</option><option>high</option><option>medium</option><option>low</option></select></Field>
            </div>
            <RefStrip label="Reference images" hint="Image-to-image / edit (supported by OpenAI-style edit endpoints & fal). Paste or drop images or videos." items={refs} onRemove={(i) => setRefs(refs.filter((_, k) => k !== i))} onAdd={(f) => addRefs(f)} multiple pickerRef={refPicker} />
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Duration"><div className="flex gap-1 flex-wrap">{[4, 5, 8, 10, 12].map((k) => <button key={k} type="button" aria-pressed={secs === k} onClick={() => setSecs(k)} className={cx("px-2.5 h-9 rounded-lg text-xs ring-1 transition", secs === k ? "bg-violet-500/25 text-[color:var(--on-tint)] ring-violet-400/60" : "bg-[var(--surface)] text-slate-400 ring-[var(--border)]")}>{k}s</button>)}</div></Field>
              <Field label="Resolution"><select className="input" value={res} onChange={(e) => setRes(e.target.value)}><option>480p</option><option>720p</option><option>1080p</option></select></Field>
            </div>
            <RefStrip label={extend ? "Start frame (extending clip)" : "Start frame (image-to-video)"} hint="Upload an image — or a video to continue from its last frame. Generated images can be sent here from the gallery." items={start ? [start] : []} onRemove={() => { setStart(null); setExtend(null); setExtendOpen(false); }} onAdd={(f) => addRefs(f, true)} pickerRef={startPicker} />
            {extend && (
              <div className="rounded-xl bg-emerald-400/10 ring-1 ring-emerald-400/30 p-3 space-y-2.5">
                <div className="text-xs text-emerald-200 flex items-center gap-2 flex-wrap">
                  <FastForward className="size-4" /> Extending clip <span className="font-mono">{extend.id.slice(-6)}</span>
                  <span className="text-emerald-300/80">· {extend.params.seconds as number}s · {extend.params.aspect as string}</span>
                  <button type="button" className="ml-auto p-1 rounded hover:bg-white/10" title="Stop extending" aria-label="Stop extending" onClick={() => { setExtend(null); setStart(null); setExtendOpen(false); }}><X className="size-3.5" /></button>
                </div>
                <div className="text-[11.5px] text-emerald-200/80 leading-relaxed">The last frame of the clip becomes the first frame of the new one — the scene continues seamlessly and the result is linked to its parent.</div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] text-emerald-200/85">Extra length</span>
                  {[2, 4, 5, 8, 10].map((k) => (
                    <button key={k} type="button" aria-pressed={extendSecs === k} onClick={() => { setExtendSecs(k); setSecs(k); }} className={cx("px-2 h-7 rounded-lg text-[11px] ring-1 transition", extendSecs === k ? "bg-emerald-400/25 text-[color:var(--on-tint)] ring-emerald-300/60" : "bg-[var(--surface)] text-slate-400 ring-[var(--border)] hover:text-[var(--text)]")}>+{k}s</button>
                  ))}
                </div>
              </div>
            )}
            {!extend && (
              <button type="button" className="btn btn-sm w-full justify-center" aria-expanded={extendOpen} onClick={() => (extendOpen ? setExtendOpen(false) : openExtendPicker())} title="Extend an existing clip from its last frame">
                <FastForward className="size-3.5" /> Extend an existing clip<Chevron open={extendOpen} className="size-3.5 text-slate-500" />
              </button>
            )}
            {extendOpen && !extend && (
              <div className="rounded-xl bg-[var(--surface)] ring-1 ring-[var(--border)] p-2.5 space-y-2 max-h-56 overflow-auto fade-up">
                <div className="text-[11px] text-slate-500">Pick a finished clip to extend</div>
                {items.filter((i) => i.kind === "video" && i.status === "done").length === 0 && <div className="text-[11.5px] text-slate-500">No finished video yet — generate one first.</div>}
                {items.filter((i) => i.kind === "video" && i.status === "done").map((v) => (
                  <button key={v.id} type="button" onClick={() => void doExtend(v)} className="w-full flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-left">
                    <span className="size-9 rounded-lg overflow-hidden bg-black/40 shrink-0"><video src={`/api/media/file/${v.id}#t=0.1`} muted preload="metadata" className="size-full object-cover" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[12px] truncate">{v.prompt}</span><span className="text-[10.5px] text-slate-500">{v.params.seconds as number}s · {timeAgo(v.createdAt)}</span></span>
                    <FastForward className="size-3.5 text-emerald-300 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <div className="rounded-xl bg-[var(--surface)] ring-1 ring-[var(--border)]">
          <button type="button" className="w-full flex items-center gap-2 px-3 h-10 text-[12.5px] font-medium" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced}>
            <SlidersHorizontal className="size-3.5 text-slate-500" /> Advanced
            <span className="text-[11px] text-slate-500 font-normal">negative prompt · seed</span>
            <Chevron open={advanced} className="ml-auto size-4 text-slate-500" />
          </button>
          {advanced && (
            <div className="px-3 pb-3 space-y-3 fade-up">
              <Field label="Negative prompt"><input className="input" value={neg} onChange={(e) => setNeg(e.target.value)} placeholder="blurry, low quality, watermark" /></Field>
              <Field label="Seed" hint="Empty = random">
                <div className="flex gap-2">
                  <input className="input" type="number" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="random" />
                  <button type="button" className="btn btn-icon" title="Random seed" aria-label="Random seed" onClick={() => setSeed(String(Math.floor(Math.random() * 1e9)))}><Dices className="size-4" /></button>
                </div>
                <label className="flex items-center gap-2 mt-2 text-[11.5px] text-slate-400 cursor-pointer">
                  <input type="checkbox" checked={lockSeed} onChange={(e) => setLockSeed(e.target.checked)} className="accent-violet-500" />
                  Lock the seed of the selected result (reproducible variations)
                </label>
              </Field>
            </div>
          )}
        </div>
      </div>
      <div className="sticky bottom-0 p-4 pt-2 bg-gradient-to-t from-[var(--panel)] via-[var(--panel)] to-transparent">
        <button type="button" className="btn btn-send w-full !h-11 text-sm" disabled={busy} onClick={() => generate()}>
          {busy ? <><Spinner /> {mode === "image" ? "Generating…" : "Submitting…"}</> : <><Sparkles className="size-4" /> {mode === "image" ? `Generate ${n > 1 ? n + " images" : "image"}` : extend ? "Generate extension" : "Generate video"}</>}
        </button>
      </div>
    </div>
  );
  const controlsBody = (
    <>
      <div className="px-4 pt-4"><Tabs value={mode} onChange={setMode} className="w-full [&>button]:flex-1 [&>button]:justify-center" tabs={[{ id: "image", label: <><ImageIcon className="size-3.5" /> Image</> }, { id: "video", label: <><Video className="size-3.5" /> Video</> }]} /></div>
      {Controls}
    </>
  );

  /* ── the blank canvas: what the studio opens on ── */
  const EmptyCanvas = (
    <div className="w-full min-w-0 max-w-3xl mx-auto animate-fade-up px-1 sm:px-4">
      <div className="relative overflow-hidden rounded-[28px] card p-6 sm:p-8">
        <div className="absolute -top-28 -right-20 size-72 rounded-full bg-violet-500/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -left-24 size-72 rounded-full bg-cyan-400/15 blur-3xl pointer-events-none" />
        <div className="absolute inset-0 [background-image:radial-gradient(rgba(148,163,184,.3)_1px,transparent_1px)] [background-size:22px_22px] opacity-40 [mask-image:radial-gradient(70%_60%_at_50%_0%,black,transparent)] pointer-events-none" />
        <div className="relative grid sm:grid-cols-[auto_minmax(0,1fr)] gap-6 items-center">
          <FramePreview aspect={effAspect} mode={mode} secs={secs} res={res} />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[.14em] text-violet-300 mb-2">New creation</div>
            <h2 className="text-2xl font-semibold tracking-tight break-words">What should we make today?</h2>
            <p className="text-[13.5px] text-slate-400 mt-1.5 leading-relaxed break-words">{mode === "image" ? "Describe a scene, a product, a poster — the studio renders it with your chosen model." : "Describe a shot and the studio animates it. Start from an image, or pick a finished clip and extend it."}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {ref ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 text-emerald-200 ring-1 ring-emerald-400/25"><span className="size-1.5 rounded-full bg-emerald-400" /> Model ready · <b className="font-mono">{split(ref)?.modelId}</b></span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2.5 py-1 text-amber-200 ring-1 ring-amber-400/25">No {mode} model enabled · <Link href="/providers" className="underline">enable one</Link></span>
              )}
              <span className="text-slate-500">{items.length ? `${items.length} creation${items.length === 1 ? "" : "s"} in your history` : "Your first creation starts here"}</span>
            </div>
          </div>
        </div>
        <div className="relative mt-7">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">Start from an idea</div>
          <div className="grid sm:grid-cols-2 gap-2">
            {STARTERS[mode].map((s) => (
              <button key={s.text} type="button" onClick={() => { setPrompt(s.text); setCtlOpen(true); }} className="group text-left flex items-start gap-3 px-3.5 py-3 rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)] hover:ring-violet-400/60 hover:bg-violet-500/10 transition">
                <span className="size-9 rounded-xl grid place-items-center bg-gradient-to-br from-violet-500/30 to-cyan-400/20 text-violet-200 shrink-0 transition group-hover:from-violet-500 group-hover:to-cyan-400 group-hover:text-[#fff]"><s.icon className="size-4" /></span>
                <span className="text-[12.5px] leading-snug text-slate-300 pt-1.5 min-w-0 break-words">{s.text}</span>
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {mode === "image" ? (
              <button type="button" onClick={() => { refPicker.current?.click(); setCtlOpen(true); }} className="btn btn-sm"><ImagePlus className="size-3.5" /> Use a reference image</button>
            ) : (
              <>
                <button type="button" onClick={() => { startPicker.current?.click(); setCtlOpen(true); }} className="btn btn-sm"><ImageIcon className="size-3.5" /> Image to video</button>
                <button type="button" onClick={openExtendPicker} className="btn btn-sm"><FastForward className="size-3.5" /> Extend an existing clip</button>
              </>
            )}
            {presetOpen === false && <button type="button" onClick={() => { setPresetOpen(true); setCtlOpen(true); }} className="btn btn-sm"><Sparkles className="size-3.5" /> Browse the prompt library</button>}
          </div>
        </div>
      </div>
      {items.length > 0 && (
        <div className="mt-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2 px-1">Recent creations</div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {items.slice(0, 12).map((it) => (
              <button key={it.id} type="button" onClick={() => openItem(it)} title={it.prompt} aria-label={it.prompt} className="size-16 shrink-0 rounded-xl overflow-hidden bg-[var(--surface)] ring-1 ring-[var(--border)] hover:ring-violet-400/60 transition relative group">
                {it.status === "done" && it.file ? (
                  it.kind === "image" ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={`/api/media/file/${it.id}`} alt="" loading="lazy" className="size-full object-cover" />
                  ) : (
                    <video src={`/api/media/file/${it.id}#t=0.1`} muted preload="metadata" className="size-full object-cover" />
                  )
                ) : (
                  <div className="size-full grid place-items-center"><Loader2 className="size-4 animate-spin text-violet-300" /></div>
                )}
                <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition grid place-items-center text-[#fff]">
                  {it.kind === "video" ? <Film className="size-4" /> : <ImageIcon className="size-4" />}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const Viewer = (
    <div className="h-full flex flex-col min-w-0">
      <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)] place-items-center p-4 sm:p-6 relative overflow-hidden">
        {busy && mode === "image" && !cur && (
          <div className="absolute inset-4 sm:inset-6 grid place-items-center rounded-[28px] shimmer z-10"><div className="text-center"><Loader2 className="size-8 animate-spin text-violet-300 mx-auto mb-3" /><div className="text-sm text-slate-300">Rendering your image…</div></div></div>
        )}
        {/* back to the welcome canvas from an open asset */}
        {cur && (
          <button type="button" className="absolute left-4 top-4 z-20 btn btn-sm shadow-lg" onClick={newCreation} title="Back to the welcome page">
            <ArrowLeft className="size-3.5" /> Back
          </button>
        )}
        {/* full screen preview of the open asset */}
        {cur && cur.status === "done" && cur.file && (
          <button type="button" className="absolute right-4 top-4 z-20 btn btn-sm btn-icon shadow-lg" onClick={() => openFull(cur)} title="Show this asset full screen" aria-label="Show this asset full screen">
            <Maximize2 className="size-3.5" />
          </button>
        )}
        {seq && chain.length > 1 ? (
          <SequencePlayer parts={chain} onExit={() => setSeq(false)} />
        ) : !cur ? (
          EmptyCanvas
        ) : cur.status === "done" && cur.file ? (
          cur.kind === "image" ? (
            compareWith && compareWith.status === "done" && compareWith.file ? (
              <div className="relative h-full w-full select-none touch-none" onPointerDown={cmpDrag} style={{ cursor: "ew-resize" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/media/file/${cur.id}`} alt={cur.prompt} className="absolute inset-0 m-auto max-w-full max-h-full rounded-2xl shadow-2xl object-contain" />
                <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - cmpPos}% 0 0 round 16px)` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/media/file/${compareWith.id}`} alt="" className="absolute inset-0 size-full object-contain" />
                </div>
                <div className="absolute top-0 bottom-0 w-0.5 bg-[#fff]/90 shadow-[0_0_12px_rgba(255,255,255,.6)]" style={{ left: `${cmpPos}%` }}>
                  <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-8 rounded-full bg-[#fff] shadow-lg grid place-items-center">
                    <ChevronsLeftRight className="size-4 text-[#0f172a]" />
                  </div>
                </div>
                <div className="absolute left-3 top-3 badge badge-acc">A · current</div>
                <div className="absolute right-3 top-3 badge">B · {compareWith.id.slice(-6)}</div>
                <button type="button" className="absolute right-3 bottom-3 btn btn-sm" onClick={() => setCompareWith(null)}><X className="size-3.5" /> Exit compare</button>
              </div>
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img key={cur.id} src={`/api/media/file/${cur.id}`} alt={cur.prompt} className="max-w-full max-h-full rounded-2xl shadow-2xl object-contain fade-up" />
            )
          ) : <video key={cur.id} src={`/api/media/file/${cur.id}`} controls loop autoPlay playsInline className="max-w-full max-h-full rounded-2xl shadow-2xl fade-up" />
        ) : cur.status === "error" ? (
          <div className="max-w-md text-center"><div className="size-14 rounded-2xl bg-rose-400/15 grid place-items-center mx-auto mb-3"><X className="size-7 text-rose-300" /></div><div className="font-medium text-rose-200">Generation failed</div><div className="text-xs text-rose-300/80 mt-2 whitespace-pre-wrap break-words max-h-40 overflow-auto">{cur.error}</div><button type="button" className="btn btn-sm mt-4" onClick={() => void generate({ prompt: cur.prompt })}><Repeat2 className="size-3.5" /> Try again</button></div>
        ) : cur.kind === "image" ? (
          <div className="w-full max-w-md text-center">
            <div className="mx-auto mb-4 size-44 rounded-[24px] shimmer grid place-items-center"><ImageIcon className="size-8 text-violet-300" /></div>
            <div className="font-medium">{cur.status === "queued" ? "Queued" : "Rendering image…"}</div>
            <div className="text-xs text-slate-500 mt-1">{cur.providerName} · {cur.modelId}</div>
            <div className="text-xs text-slate-400 mt-2">{cur.status === "queued" ? "Free providers are paced automatically — it starts as soon as a slot frees up." : "Renders in the background — safe to leave this page"}</div>
          </div>
        ) : (
          <div className="w-full max-w-md text-center">
            <div className="mx-auto mb-4 size-24 rounded-[24px] bg-[var(--surface)] ring-1 ring-[var(--border)] grid place-items-center"><Film className="size-10 text-violet-300 animate-pulse" /></div>
            <div className="font-medium">Rendering video…</div>
            <div className="text-xs text-slate-500 mt-1">{cur.providerName} · {cur.modelId}</div>
            <div className="h-2 rounded-full bg-[var(--surface-2)] mt-5 overflow-hidden"><div className="h-full bg-gradient-to-r from-violet-400 to-cyan-300 transition-all duration-1000" style={{ width: `${Math.max(4, cur.progress || 0)}%` }} /></div>
            <div className="text-xs text-slate-400 mt-2">{Math.round(cur.progress || 0)}% · runs in the background, safe to leave this page</div>
          </div>
        )}
      </div>
      {cur && (
        <div className="shrink-0 px-4 sm:px-6 pb-4">
          <div className="card2 p-3">
            <div className="text-[13px] text-slate-200 line-clamp-2">{cur.prompt}</div>
            <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-1 items-center">
              <span>Model: <b className="text-slate-300">{cur.modelId}</b> · {cur.providerName}</span>
              <span>{timeAgo(cur.createdAt)}</span>
              {cur.kind === "video" && chain.length > 1 && <span className="text-emerald-300">Part {partNo} of {chain.length} in this sequence</span>}
            </div>
            {cur.kind === "video" && chain.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {chain.map((c, i) => (
                  <button key={c.id} type="button" title={c.prompt} onClick={() => { setSeq(false); setSel(c.id); }} className={cx("btn btn-sm", c.id === cur.id ? "btn-primary" : "")}>{i === 0 ? "Original" : `Part ${i + 1}`}{c.id === cur.id ? "" : ` · ${c.params.seconds as number}s`}</button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {cur.status === "done" && cur.file && <button type="button" className="btn btn-sm" title="Show this asset full screen" onClick={() => openFull(cur)}><Maximize2 className="size-3.5" /> Full screen</button>}
              {cur.status === "done" && cur.file && <button type="button" className="btn btn-sm" title="Download this asset" onClick={() => downloadItem(cur)}><Download className="size-3.5" /> Download</button>}
              <button type="button" className="btn btn-sm" onClick={() => { setPrompt(cur.prompt); setNeg(cur.negative || ""); setMode(cur.kind); }}><Repeat2 className="size-3.5" /> Reuse prompt</button>
              {cur.kind === "image" && cur.status === "done" && (
                <>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void animate(cur)}><Video className="size-3.5" /> Animate → video</button>
                  <button type="button" className="btn btn-sm" onClick={() => void asReference(cur)}><ImageIcon className="size-3.5" /> Use as reference</button>
                  <button type="button" className="btn btn-sm" onClick={() => { setMode("image"); void generate({ seed: Math.floor(Math.random() * 1e9), n: 1, prompt: cur.prompt }); }}><Dices className="size-3.5" /> Variation</button>
                  <button type="button" className="btn btn-sm" onClick={() => void makeVariations(cur, 4)} disabled={busy}><Grid2x2 className="size-3.5" /> 4-up variations</button>
                  <button type="button" className="btn btn-sm" onClick={startCompare}><Columns2 className="size-3.5" /> Compare</button>
                </>
              )}
              {cur.kind === "video" && cur.status === "done" && (
                <>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void doExtend(cur)}><FastForward className="size-3.5" /> Extend video</button>
                  {chain.length > 1 && <button type="button" className="btn btn-sm" onClick={() => setSeq(true)}><Play className="size-3.5" /> Play sequence</button>}
                </>
              )}
              <button type="button" className="btn btn-sm btn-icon" title="Copy prompt" aria-label="Copy prompt" onClick={() => copyText(cur.prompt, "Prompt copied")}><Copy className="size-3.5" /></button>
              {cur.params?.seed != null && <button type="button" className="btn btn-sm btn-icon" title="Copy seed" aria-label="Copy seed" onClick={() => copyText(String(cur.params.seed), "Seed copied")}><Dices className="size-3.5" /></button>}
              {cur.params?.seed != null && <span className="badge self-center">seed {String(cur.params.seed)}</span>}
              <button type="button" className={cx("btn btn-sm btn-icon", cur.favorite && "text-rose-300")} title={cur.favorite ? "Remove from favourites" : "Add to favourites"} aria-label={cur.favorite ? "Remove from favourites" : "Add to favourites"} aria-pressed={!!cur.favorite} onClick={() => void fav(cur)}><Heart className={cx("size-3.5", cur.favorite && "fill-current")} /></button>
              <button type="button" className={cx("btn btn-sm btn-danger", confirmId === cur.id && "ring-1 ring-rose-400")} title="Delete this creation" aria-label="Delete this creation" onClick={() => askDelete(cur)}><Trash2 className="size-3.5" />{confirmId === cur.id ? "Click again to delete" : "Delete"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const Gallery = (
    <div className="h-full flex flex-col min-w-0">
      <div className="p-3 space-y-2 shrink-0">
        <div className="relative"><Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className="input !h-8 !pl-8 !text-xs" placeholder="Search history" aria-label="Search history" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Tabs value={filter} onChange={setFilter} tabs={[{ id: "all", label: "All" }, { id: "image", label: "Images" }, { id: "video", label: "Videos" }, { id: "fav", label: <Star className="size-3" />, title: "Favourites" }]} className="w-full [&>button]:flex-1 [&>button]:justify-center" />
        {cmpPick && (
          <div className="flex items-center gap-2 rounded-xl bg-violet-500/15 ring-1 ring-violet-400/40 px-2.5 py-2 text-[11.5px] text-violet-100 fade-up">
            <Columns2 className="size-3.5 shrink-0" /><span className="flex-1">Pick the image to compare with the current one.</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCmpPick(false)}>Cancel</button>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn btn-sm flex-1" title="Download every finished asset as a zip" disabled={exporting || !items.some((i) => i.status === "done" && i.file)} onClick={() => void exportAll()}>{exporting ? <Spinner className="size-3.5" /> : <Download className="size-3.5" />} Export all (.zip)</button>
          <button type="button" className="btn btn-sm btn-icon" title="Refresh" aria-label="Refresh history" onClick={() => media.reload(true)}><RefreshCw className="size-3.5" /></button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 grid grid-cols-2 gap-2 content-start">
        {gallery.map((it) => (
          <div key={it.id} className={cx("relative aspect-square rounded-xl overflow-hidden bg-[var(--surface)] ring-1 ring-[var(--border)] group transition", cur?.id === it.id ? "ring-2 ring-violet-400" : "hover:ring-violet-400/60", cmpPick && it.kind === "image" && it.status === "done" && it.id !== cur?.id && "ring-2 ring-cyan-300/70")}>
            <button type="button" onClick={() => openItem(it)} aria-label={`${it.kind}: ${it.prompt}`} aria-pressed={cur?.id === it.id} onContextMenu={(e) => { e.preventDefault(); if (cur?.kind === "image" && cur.id !== it.id && it.kind === "image" && it.status === "done") { setCompareWith(it); setCmpPos(50); toast("Drag the divider to compare the two images", "info"); } }} className="absolute inset-0 size-full">
              {it.status === "done" && it.file ? (it.kind === "image" ? <img src={`/api/media/file/${it.id}`} alt="" loading="lazy" className="size-full object-cover" /* eslint-disable-line @next/next/no-img-element */ /> : <video src={`/api/media/file/${it.id}#t=0.1`} muted preload="metadata" className="size-full object-cover" />) : it.status === "error" ? <div className="size-full grid place-items-center bg-rose-400/10"><X className="size-6 text-rose-300" /></div> : <div className="size-full grid place-items-center shimmer"><Loader2 className="size-5 animate-spin text-violet-300" /></div>}
            </button>
            <span className="absolute left-1.5 top-1.5 size-5 rounded-md bg-black/60 grid place-items-center text-[#fff] pointer-events-none">{it.kind === "video" ? <Film className="size-3" /> : <ImageIcon className="size-3" />}</span>
            {it.extendedFrom && <span className="absolute left-8 top-1.5 size-5 rounded-md bg-emerald-500/85 grid place-items-center text-[#fff] pointer-events-none" title="Extension of an earlier clip"><FastForward className="size-3" /></span>}
            {it.favorite && <Heart className="absolute right-1.5 bottom-1.5 size-3.5 fill-rose-400 text-rose-400 pointer-events-none drop-shadow" />}
            {/* download straight from the history */}
            {it.status === "done" && it.file && (
              <button
                type="button"
                aria-label={`Download: ${it.prompt}`}
                title="Download this creation"
                onClick={(e) => { e.stopPropagation(); downloadItem(it); }}
                className="absolute right-1.5 top-9 size-6 rounded-lg grid place-items-center text-[#fff] transition bg-black/65 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-violet-500"
              >
                <Download className="size-3.5" />
              </button>
            )}
            {/* deleting straight from the history: the first click arms it, the second one removes it */}
            <button
              type="button"
              aria-label={`Delete: ${it.prompt}`}
              title={confirmId === it.id ? "Click again to delete" : "Delete this creation"}
              onClick={() => askDelete(it)}
              className={cx(
                "absolute right-1.5 top-1.5 size-6 rounded-lg grid place-items-center text-[#fff] transition",
                confirmId === it.id ? "bg-rose-500 opacity-100 shadow-lg" : "bg-black/65 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-rose-500",
              )}
            >
              <Trash2 className="size-3.5" />
            </button>
            <span className={cx("absolute inset-x-0 bottom-0 p-1.5 text-[9.5px] text-[#fff]/85 bg-gradient-to-t from-black/80 to-transparent transition truncate pointer-events-none", it.favorite ? "pr-7" : "", "opacity-0 group-hover:opacity-100")}>{it.prompt}</span>
          </div>
        ))}
        {!gallery.length && (
          <div className="col-span-2 text-center py-10 px-4">
            <div className="mx-auto size-12 rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--border)] grid place-items-center mb-3"><Sparkles className="size-5 text-violet-300" /></div>
            <div className="text-xs font-medium">{q || filter !== "all" ? "Nothing matches this view" : "Nothing here yet"}</div>
            <div className="text-[11px] text-slate-500 mt-1">{q || filter !== "all" ? "Try another filter or search." : "Everything you generate lands here."}</div>
            {(q || filter !== "all") && <button type="button" className="btn btn-sm mt-3" onClick={() => { setQ(""); setFilter("all"); }}>Show everything</button>}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-full relative flex flex-col md:flex-row min-w-0 overflow-y-auto md:overflow-hidden">
      {full && (
        <div ref={fsRef} className="fixed inset-0 z-[90] bg-black/95 backdrop-blur-sm flex flex-col" role="dialog" aria-modal="true" aria-label="Full screen preview">
          <div className="flex items-center gap-2 p-3 sm:px-4 shrink-0">
            <span className="text-xs text-white/75 truncate flex-1 min-w-0">{full.prompt}</span>
            <span className="badge badge-acc hidden sm:inline-flex">{full.kind === "video" ? "Video" : "Image"}</span>
            {full.file && <button type="button" className="btn btn-sm btn-icon" title="Download this asset" aria-label="Download this asset" onClick={() => downloadItem(full)}><Download className="size-3.5" /></button>}
            <button type="button" className="btn btn-sm btn-icon" title={nativeFs ? "Leave the browser full screen" : "Use the browser full screen"} aria-label={nativeFs ? "Leave the browser full screen" : "Use the browser full screen"} onClick={() => void toggleNativeFull()}>{nativeFs ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}</button>
            <button type="button" className="btn btn-sm btn-icon" title="Close the full screen preview" aria-label="Close the full screen preview" onClick={() => setFull(null)}><X className="size-3.5" /></button>
          </div>
          <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)] place-items-center p-3 sm:p-6" onClick={() => setFull(null)}>
            {full.kind === "image" ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={`/api/media/file/${full.id}`} alt={full.prompt} onClick={(e) => e.stopPropagation()} className="max-w-full max-h-full object-contain rounded-xl" />
            ) : (
              <video src={`/api/media/file/${full.id}`} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} className="max-w-full max-h-full rounded-xl" />
            )}
          </div>
        </div>
      )}
      {variations && (
        <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm grid place-items-center p-6 fade-up" role="dialog" aria-label="Variations">
          <div className="w-full max-w-3xl card2 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Grid2x2 className="size-4 text-violet-300" />
              <span className="font-semibold flex-1">Variations</span>
              <span className="text-[11px] text-slate-500 hidden sm:inline">Same prompt, different seeds — click one to keep it</span>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" title="Close" aria-label="Close variations" onClick={() => setVariations(null)}><X className="size-4" /></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {variations.map((id) => {
                const v = items.find((i) => i.id === id);
                return (
                  <button key={id} type="button" onClick={() => { if (v?.status === "done") { setSel(id); setVariations(null); } }} aria-label={v ? `Variation ${v.status}` : "Variation"} className="relative aspect-square rounded-xl overflow-hidden bg-[var(--surface)] ring-1 ring-[var(--border)] hover:ring-violet-400 transition">
                    {v?.status === "done" && v.file ? <img src={`/api/media/file/${id}`} alt="" className="size-full object-cover" /* eslint-disable-line @next/next/no-img-element */ /> : <div className="size-full grid place-items-center shimmer"><Loader2 className="size-5 animate-spin text-violet-300" /></div>}
                    {v?.params?.seed != null && <span className="absolute bottom-1 left-1 badge badge-acc">seed {String(v.params.seed)}</span>}
                    {v?.status === "error" && <div className="absolute inset-0 grid place-items-center bg-rose-500/15"><X className="size-6 text-rose-300" /></div>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <div className="md:hidden flex items-center gap-3 px-4 pt-4 pb-1">
        <div className="size-10 rounded-2xl grid place-items-center bg-gradient-to-br from-violet-500/25 to-cyan-400/15 text-violet-200 ring-1 ring-white/10"><Clapperboard className="size-5" /></div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">Media Studio</h1>
          <p className="text-xs text-slate-400">{mode === "image" ? "Image generation" : "Video generation"} · {items.length} creation{items.length === 1 ? "" : "s"}</p>
        </div>
        {cur && <button type="button" className="btn btn-sm" onClick={newCreation}><Plus className="size-3.5" /> New</button>}
      </div>
      {/* controls: an inline, resizable panel on desktop; always in flow on phones */}
      {mobile ? (
        <aside className="shrink-0 bg-[var(--panel)]">{controlsBody}</aside>
      ) : (
        <aside style={{ width: ctlOpen ? cw : 0, maxWidth: ctlOpen ? "clamp(280px, 34vw, 420px)" : 0 }} inert={!ctlOpen} aria-hidden={!ctlOpen} className={cx("relative shrink-0 overflow-hidden bg-[var(--panel)] shadow-[1px_0_0_var(--line)] ease-out", !aCtl && "transition-[width] duration-200", !ctlOpen && "pointer-events-none")}>
          <div className="h-full flex flex-col" style={{ width: cw, minWidth: 280 }}>{controlsBody}</div>
          <div onPointerDown={dCtl} className={cx("absolute top-0 bottom-0 right-0 z-10 w-[6px] cursor-col-resize touch-none transition", aCtl ? "bg-violet-400/50" : "hover:bg-violet-400/25")} />
        </aside>
      )}
      <section className="flex-1 min-w-0 min-h-[480px] md:min-h-0 flex flex-col relative aurora">
        <div className="hidden md:flex items-center gap-2 px-3 h-12 shrink-0 border-b border-[var(--line)] bg-[var(--panel)]">
          <PanelButton side="left" open={ctlOpen} onClick={() => setCtlOpen(!ctlOpen)} label="studio controls" />
          <Clapperboard className="size-4 text-violet-300 shrink-0" />
          <span className="font-semibold text-sm hidden lg:inline">Media Studio</span>
          <button type="button" className={cx("btn btn-sm ml-1", !cur && "btn-primary")} onClick={newCreation} title="Start a new creation"><Plus className="size-3.5" /> New creation</button>
          <div className="flex-1" />
          {running > 0 && <span className="hidden xl:inline-flex items-center gap-1.5 text-xs text-slate-400"><Loader2 className="size-3.5 animate-spin" />{running} rendering</span>}
          {cur && <span className="hidden xl:inline text-xs text-slate-500 max-w-[280px] truncate">{cur.prompt}</span>}
          <PanelButton side="right" open={galOpen} onClick={() => setGalOpen(!galOpen)} label="history" />
        </div>
        <div className="flex-1 min-h-0">{Viewer}</div>
      </section>
      {/* history: same inline panel pattern on the right */}
      {mobile ? (
        <aside className="shrink-0 h-[400px] flex flex-col bg-[var(--panel)]">{Gallery}</aside>
      ) : (
        <aside style={{ width: galOpen ? gw : 0, maxWidth: galOpen ? "clamp(220px, 26vw, 340px)" : 0 }} inert={!galOpen} aria-hidden={!galOpen} className={cx("relative shrink-0 overflow-hidden bg-[var(--panel)] shadow-[-1px_0_0_var(--line)] ease-out", !aGal && "transition-[width] duration-200", !galOpen && "pointer-events-none")}>
          <div className="h-full flex flex-col" style={{ width: gw, minWidth: 220 }}>
            <div className="flex items-center gap-2 px-4 h-12 shrink-0 text-sm font-semibold">History <span className="badge">{items.length}</span>{running > 0 && <Loader2 className="size-3.5 animate-spin text-violet-300" />}</div>
            <div className="flex-1 min-h-0">{Gallery}</div>
          </div>
          <div onPointerDown={dGal} className={cx("absolute top-0 bottom-0 left-0 z-10 w-[6px] cursor-col-resize touch-none transition", aGal ? "bg-violet-400/50" : "hover:bg-violet-400/25")} />
        </aside>
      )}
    </div>
  );
}

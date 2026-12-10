#!/usr/bin/env python3
"""Lint follow-ups: prefill via the event bus, router navigation on the Skills page,
Studio: memoised list, zip export through fetch, inline img lint directives."""
import pathlib

ROOT = pathlib.Path("/home/z/my-project")


def patch(rel, pairs):
    p = ROOT / rel
    s = p.read_text(encoding="utf-8")
    for old, new in pairs:
        assert s.count(old) == 1, (rel, old[:80], s.count(old))
        s = s.replace(old, new)
    p.write_text(s, encoding="utf-8")


patch("src/components/pages/Playground.tsx", [
    ('''    const stashed = takePrefill();
    if (stashed) setValue((v) => v || stashed);''',
     '''    const stashed = takePrefill();
    if (stashed) bus.dispatchEvent(new CustomEvent("prefill", { detail: stashed }));'''),
])

patch("src/components/pages/Skills.tsx", [
    ('''import { api, cx, stashPrefill, toast, useApi } from "@/lib/client";''',
     '''import { useRouter } from "next/navigation";
import { api, cx, stashPrefill, toast, useApi } from "@/lib/client";'''),
    ('''  const { data, reload } = useApi<Skill[]>("/skills");''',
     '''  const { data, reload } = useApi<Skill[]>("/skills");
  const router = useRouter();'''),
    ('''onClick={() => { stashPrefill(`/${s.name} `); location.href = "/playground"; }}>Use in Playground</button>''',
     '''onClick={() => { stashPrefill(`/${s.name} `); router.push("/playground"); }}>Use in Playground</button>'''),
])

patch("src/components/pages/Studio.tsx", [
    ('''import { api, copyText, cx, timeAgo, toast, useApi, useIsMobile, useLocal, useResize } from "@/lib/client";''',
     '''import { api, copyText, cx, downloadBlob, timeAgo, toast, useApi, useIsMobile, useLocal, useResize } from "@/lib/client";'''),
    ('''  const media = useApi<MediaItem[]>("/media");
  const items = media.data || [];''',
     '''  const media = useApi<MediaItem[]>("/media");
  const items = useMemo(() => media.data ?? [], [media.data]);'''),
    ('''  const [confirmDel, setConfirmDel] = useState(false);''',
     '''  const [confirmDel, setConfirmDel] = useState(false);
  const [exporting, setExporting] = useState(false);'''),
    ('''  const fav = async (it: MediaItem) => {''',
     '''  /* Export every finished asset as one zip. It is a download, so it goes through fetch rather than a page link. */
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
  const fav = async (it: MediaItem) => {'''),
    ('''          <a className="btn btn-sm flex-1" href="/api/media/download-all" title="Download every finished asset as a zip"><Download className="size-3.5" /> Export all (.zip)</a>''',
     '''          <button type="button" className="btn btn-sm flex-1" title="Download every finished asset as a zip" disabled={exporting || !items.some((i) => i.status === "done" && i.file)} onClick={() => void exportAll()}>{exporting ? <Spinner className="size-3.5" /> : <Download className="size-3.5" />} Export all (.zip)</button>'''),
    ('''(it.kind === "image" ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/media/file/${it.id}`} alt="" loading="lazy" className="size-full object-cover" /> : <video''',
     '''(it.kind === "image" ? <img src={`/api/media/file/${it.id}`} alt="" loading="lazy" className="size-full object-cover" /* eslint-disable-line @next/next/no-img-element */ /> : <video'''),
    ('''{v?.status === "done" && v.file ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/media/file/${id}`} alt="" className="size-full object-cover" /> : <div''',
     '''{v?.status === "done" && v.file ? <img src={`/api/media/file/${id}`} alt="" className="size-full object-cover" /* eslint-disable-line @next/next/no-img-element */ /> : <div'''),
])
print("ok")

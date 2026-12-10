import fs from "node:fs";
import path from "node:path";
import { PUBLISH_DIR, serveFile } from "@/lib/paths";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ slug: string; path?: string[] }> };
export async function GET(req: Request, ctx: Ctx) {
  const { slug, path: segs = [] } = await ctx.params;
  const root = path.join(PUBLISH_DIR, path.basename(slug));
  let rel = segs.map((s) => decodeURIComponent(s)).join("/");
  let file = path.resolve(root, rel);
  if (!file.startsWith(root)) return new Response("Forbidden", { status: 403 });
  if (fs.existsSync(/*turbopackIgnore: true*/ file) && fs.statSync(/*turbopackIgnore: true*/ file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) {
    const alt = path.join(root, rel + ".html");
    if (fs.existsSync(/*turbopackIgnore: true*/ alt)) file = alt;
    else if (!path.extname(rel)) file = path.join(root, "index.html");
  }
  rel = "";
  return serveFile(file, req);
}

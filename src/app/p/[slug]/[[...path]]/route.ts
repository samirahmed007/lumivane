import { servePublished } from "@/lib/published";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ slug: string; path?: string[] }> };

/**
 * A published site. The files live in the data folder (self-hosted / desktop),
 * in the media store (cloud) or on the connected machine (cloud + connector) —
 * the record in the store says where.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { slug, path: segs = [] } = await ctx.params;
  const rel = segs.map((s) => decodeURIComponent(s)).join("/");
  return servePublished(slug, rel, req);
}

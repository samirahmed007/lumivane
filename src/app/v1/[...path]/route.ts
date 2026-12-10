import { handleV1 } from "@/lib/gateway";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300; // Vercel plan cap; ignored on self-hosted Node

type Ctx = { params: Promise<{ path: string[] }> };
const h = async (req: Request, ctx: Ctx) => handleV1(req, (await ctx.params).path || []);
export const GET = h;
export const POST = h;
export const OPTIONS = h;
export const PUT = h;
export const DELETE = h;

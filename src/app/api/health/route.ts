import { ping } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const p = await ping();
  return Response.json({ ok: p.ok, storage: p.backend, error: p.error });
}

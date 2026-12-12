import { ping } from "@/lib/store";
import { blobProblemMessage, mediaDriver } from "@/lib/blob";

export const dynamic = "force-dynamic";

export async function GET() {
  const p = await ping();
  // The state of the media store is part of the health: a suspended store
  // makes the media and the cloud workspace unusable.
  const media = blobProblemMessage();
  return Response.json({
    ok: p.ok,
    storage: p.backend,
    error: p.error,
    media: mediaDriver(),
    ...(media ? { mediaError: media } : {}),
  });
}

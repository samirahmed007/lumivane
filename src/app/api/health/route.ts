import { ping } from "@/lib/store";
import { blobProblemMessage, mediaDriver } from "@/lib/blob";

export const dynamic = "force-dynamic";

export async function GET() {
  const p = await ping();
  // The state of the media store is part of the health: a suspended store
  // makes the media and the cloud workspace unusable. The state is kept in the
  // database, so it is the same in every instance of a serverless deployment.
  let media = blobProblemMessage();
  if (!media) {
    const rec = await import("@/lib/store").then((s) => s.get<{ message?: string }>("instance", "media-problem")).catch(() => null);
    media = rec?.message || "";
  }
  return Response.json({
    ok: p.ok,
    storage: p.backend,
    error: p.error,
    media: mediaDriver(),
    ...(media ? { mediaError: media } : {}),
  });
}

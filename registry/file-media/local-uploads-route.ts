/**
 * Serves the files `storage-local` wrote, so an uploaded image has a URL that
 * actually renders during local development.
 *
 * Install target: app/api/local-uploads/[...key]/route.ts
 *
 * The catch-all segment is the storage key, so `avatars/user_1.webp` arrives
 * as ["avatars", "user_1.webp"]. `readStored` rejoins and resolves it under
 * the local uploads directory, refusing anything that escapes: that guard is
 * the reason this route calls `readStored` instead of reading the file itself.
 * A URL is attacker-controlled input even on localhost, and `../../.env.local`
 * is the first thing anyone tries.
 *
 * Fails closed outside local mode. In production this endpoint would hand out
 * bytes from the instance filesystem, so it answers 404 there regardless of
 * what is on disk. Deleting the file is not required to make a deployment
 * safe, though there is no reason to keep it either.
 *
 * GET only. The storage family writes through `put`, not through this route,
 * so there is nothing here to POST to.
 */

import { isLocalMode } from "@/lib/data-mode";
import { readStored } from "@/lib/storage-local";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  // Next 15 made params a promise. Awaiting it is not optional: the old
  // synchronous shape throws at runtime.
  const { key } = await params;

  // isLocalMode throws when DATA_MODE holds a typo, and a 404 is the right
  // answer for a misconfigured local file route either way.
  let local = false;
  try {
    local = isLocalMode();
  } catch {
    local = false;
  }

  if (!local) {
    return new Response("Not found", { status: 404 });
  }

  const segments = (key ?? []).map((s) => decodeURIComponent(s));
  const stored = await readStored(segments.join("/"));

  if (!stored) {
    return new Response("Not found", { status: 404 });
  }

  // An uploaded file is served from the app's own origin, so a type the
  // browser will execute as a document gets neither its real content type nor
  // an inline disposition. SVG is the one people forget: it carries <script>
  // and renders as a document, so an avatar upload becomes stored XSS against
  // the app that trusted it. Images, video, audio and PDF render inline;
  // everything else downloads as bytes.
  const inlineSafe =
    /^(image\/(png|jpeg|webp|gif|avif)|video\/|audio\/|application\/pdf$)/.test(
      stored.contentType,
    );

  // Copied into a fresh Uint8Array so the body is backed by a plain
  // ArrayBuffer, which is what BodyInit accepts.
  return new Response(new Uint8Array(stored.bytes), {
    status: 200,
    headers: {
      "Content-Type": inlineSafe ? stored.contentType : "application/octet-stream",
      "Content-Length": String(stored.bytes.byteLength),
      // Local files change as you re-upload while testing, and a cached stale
      // image is a confusing thing to debug.
      "Cache-Control": "no-store",
      "Content-Disposition": inlineSafe ? "inline" : "attachment",
      // Without this the browser may sniff past the octet-stream above and
      // execute the thing anyway, which would undo the check.
      "X-Content-Type-Options": "nosniff",
    },
  });
}

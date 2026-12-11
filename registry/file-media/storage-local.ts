/**
 * The sixth storage backend: the local filesystem, for DATA_MODE=local.
 *
 * Implements the same StorageAdapter as R2, S3, UploadThing, Cloudinary and
 * Vercel Blob, so upload code does not know which one it is talking to. That
 * is the point: you build the whole upload flow, see the file appear, and
 * connect a real bucket later without touching the feature.
 *
 * Files land under `.vibekit/local/uploads`. Add `.vibekit/` to .gitignore:
 * the directory holds whatever you uploaded while testing, which is not
 * something to commit.
 *
 * Usage: nothing imports this directly. `@/lib/storage` loads it when
 * STORAGE_PROVIDER=local, and data-mode makes that the default in local mode.
 *
 *   STORAGE_PROVIDER=local
 *
 * publicUrl returns `/api/local-uploads/<key>`, which needs the route handler
 * that ships with this item at `app/api/local-uploads/[...key]/route.ts`.
 * Without it the URL 404s and an <img> renders broken, which is a confusing
 * way to discover a missing file, so install both or neither.
 *
 * NEVER in production. The route serves bytes off the instance filesystem,
 * and a serverless deployment gives every instance its own empty copy of that
 * filesystem: the upload succeeds, the next request lands elsewhere, and the
 * file is gone with no error anywhere. `dataMode()` refuses local mode in a
 * production build for exactly this reason.
 */

import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { localPath } from "@/lib/data-mode";
import type { PutInput, StorageAdapter, StoredObject } from "@/lib/storage-types";
import { toBytes } from "@/lib/storage-types";

/** Where a key lives on disk. Throws for a key that escapes the directory. */
function fileFor(key: string): string {
  return localPath("uploads", key);
}

/**
 * Best-effort content type from the extension, used only when the caller did
 * not say. The browser needs something for an <img> or a download to behave,
 * and a wrong guess here is a cosmetic problem in a local folder rather than
 * a correctness one.
 */
const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".pdf": "application/pdf",
  ".csv": "text/csv",
  ".txt": "text/plain",
  ".json": "application/json",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
};

export function contentTypeFor(key: string): string {
  return TYPES[path.extname(key).toLowerCase()] ?? "application/octet-stream";
}

export const adapter: StorageAdapter = {
  async put(input: PutInput): Promise<StoredObject> {
    const bytes = await toBytes(input.body);
    const file = fileFor(input.key);

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);

    return {
      // The key we were given is the key we used, unlike UploadThing and
      // Cloudinary which mint their own. Returned anyway so callers can keep
      // treating the response as authoritative everywhere.
      key: input.key,
      url: publicUrl(input.key),
      size: bytes.byteLength,
      contentType: input.contentType ?? contentTypeFor(input.key),
    };
  },

  async remove(key: string): Promise<void> {
    // force:true so deleting something already absent succeeds, which is what
    // every other adapter in this family does.
    await rm(fileFor(key), { force: true });
  },

  publicUrl,
};

/**
 * The URL the browser loads. Each segment is encoded separately so a key with
 * a space or a plus sign survives the round trip, while the slashes that
 * separate folders stay slashes.
 */
export function publicUrl(key: string): string {
  const segments = key.split("/").filter(Boolean).map(encodeURIComponent);
  return `/api/local-uploads/${segments.join("/")}`;
}

/**
 * Reads a stored file for the route handler. Returns null when it is absent or
 * is a directory, so the route answers 404 rather than throwing a 500.
 *
 * Exported for the route rather than inlined there, because the traversal
 * guard in `fileFor` is the only thing standing between a user-supplied URL
 * segment and the rest of the disk, and it should be impossible to write the
 * route without it.
 */
export async function readStored(
  key: string,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  let file: string;
  try {
    file = fileFor(key);
  } catch {
    return null; // escaped the directory: indistinguishable from absent
  }

  try {
    const info = await stat(file);
    if (!info.isFile()) return null;
    return { bytes: await readFile(file), contentType: contentTypeFor(key) };
  } catch {
    return null;
  }
}

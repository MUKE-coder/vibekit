/**
 * Vercel Blob.
 *
 * Honours the key you pass, which makes it the easiest of these to reason
 * about. `addRandomSuffix: false` is deliberate: with the default on, the
 * stored path is not the one you asked for and two uploads to the same key
 * silently become two objects.
 *
 * Env:
 *   BLOB_READ_WRITE_TOKEN   created for you when you add a Blob store to the
 *                           project, and present automatically on Vercel.
 */

import { del, put as blobPut } from "@vercel/blob";

import { toBytes, type PutInput, type StorageAdapter, type StoredObject } from "@/lib/storage-types";

function token(): string {
  const value = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!value) {
    throw new Error(
      "BLOB_READ_WRITE_TOKEN is not set. Add a Blob store to the project in the " +
        "Vercel dashboard, then pull the variable with `vercel env pull`.",
    );
  }
  return value;
}

export const adapter: StorageAdapter = {
  async put(input: PutInput): Promise<StoredObject> {
    const bytes = await toBytes(input.body);

    const result = await blobPut(input.key, bytes, {
      access: "public",
      token: token(),
      addRandomSuffix: false,
      ...(input.contentType ? { contentType: input.contentType } : {}),
    });

    return {
      key: result.pathname,
      url: result.url,
      size: bytes.byteLength,
      contentType: input.contentType ?? "application/octet-stream",
    };
  },

  async remove(key: string): Promise<void> {
    // del takes a URL or a pathname; a missing object is not an error.
    await del(key, { token: token() });
  },

  publicUrl(key: string): string {
    const base = process.env.BLOB_PUBLIC_BASE_URL?.trim();
    if (!base) {
      throw new Error(
        "BLOB_PUBLIC_BASE_URL is not set, so a public URL cannot be built from a key " +
          "alone. Store the `url` that put() returned instead, which is the usual way " +
          "to use Vercel Blob.",
      );
    }
    return `${base.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`;
  },
};

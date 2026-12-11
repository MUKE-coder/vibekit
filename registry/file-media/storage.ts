/**
 * One upload API, five backends behind it.
 *
 * Feature code calls put, remove and publicUrl. Which service those reach is
 * STORAGE_PROVIDER, so moving from UploadThing to R2 is an env change and a
 * dependency install, not a rewrite of every upload path.
 *
 * Usage:
 *   import { put, remove, publicUrl } from "@/lib/storage";
 *
 *   const stored = await put({
 *     key: `avatars/${user.id}.webp`,
 *     body: await file.arrayBuffer(),
 *     contentType: file.type,
 *   });
 *   // stored.key is the authoritative key: SAVE THAT, not the one you asked
 *   // for. UploadThing and Cloudinary both mint their own.
 *
 *   await remove(stored.key);
 *
 * Env:
 *   STORAGE_PROVIDER   local | uploadthing | r2 | s3 | cloudinary | vercel-blob
 *                      (default: local when DATA_MODE=local, else uploadthing)
 *   DATA_MODE          local | production
 *
 * `local` writes to disk instead of a bucket, so the upload flow can be built
 * and seen working before anyone signs up for storage. It is selected
 * automatically in local mode, which is what makes DATA_MODE a single switch
 * rather than a variable you then have to remember to pair with this one.
 */

import { isLocalMode } from "@/lib/data-mode";
import type { PutInput, StorageAdapter, StoredObject } from "@/lib/storage-types";

export type { PutInput, StorageAdapter, StoredObject };

export type StorageProvider =
  | "local"
  | "uploadthing"
  | "r2"
  | "s3"
  | "cloudinary"
  | "vercel-blob";

const LOADERS: Record<StorageProvider, () => Promise<StorageAdapter>> = {
  local: async () => (await import("@/lib/storage-local")).adapter,
  uploadthing: async () => (await import("@/lib/storage-uploadthing")).adapter,
  r2: async () => (await import("@/lib/storage-r2")).adapter,
  s3: async () => (await import("@/lib/storage-s3")).adapter,
  cloudinary: async () => (await import("@/lib/storage-cloudinary")).adapter,
  "vercel-blob": async () => (await import("@/lib/storage-vercel-blob")).adapter,
};

function selected(): StorageProvider {
  // An explicit STORAGE_PROVIDER always wins, so local mode can still be
  // pointed at a real bucket when that is what you are testing.
  const fallback = isLocalMode() ? "local" : "uploadthing";
  const raw = (process.env.STORAGE_PROVIDER ?? fallback).trim().toLowerCase();
  if (raw in LOADERS) return raw as StorageProvider;
  throw new Error(
    `STORAGE_PROVIDER is "${raw}", which is not one of: ${Object.keys(LOADERS).join(", ")}`,
  );
}

let cached: Promise<StorageAdapter> | null = null;

/**
 * Imported lazily, and this is the point of the whole file: a static import of
 * all five would pull every SDK into the bundle, and fail at module load for
 * the four whose packages are not installed. You install only the one you use.
 */
function active(): Promise<StorageAdapter> {
  cached ??= LOADERS[selected()]();
  return cached;
}

/** Uploads bytes. The returned key is authoritative; store it, not your input. */
export async function put(input: PutInput): Promise<StoredObject> {
  return (await active()).put(input);
}

/** Deletes by the key that put returned. Succeeds when already absent. */
export async function remove(key: string): Promise<void> {
  return (await active()).remove(key);
}

/** The URL a browser should load. Throws for a provider with no public URLs. */
export async function publicUrl(key: string): Promise<string> {
  return (await active()).publicUrl(key);
}

/** Which backend is in use, for a health endpoint or a debug line. */
export function storageProviderName(): StorageProvider {
  return selected();
}

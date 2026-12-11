/**
 * UploadThing. The default.
 *
 * Chosen as the default because it is the one backend here that needs no
 * bucket, no CORS rules and no IAM policy: a token and you are uploading.
 *
 * The tradeoff to know about: UploadThing mints its own key, so the `key` you
 * pass is only a filename hint. Persist the returned key.
 *
 * Env:
 *   UPLOADTHING_TOKEN   from the API Keys tab at https://uploadthing.com
 */

import { UTApi } from "uploadthing/server";

import { basename, toBytes, type PutInput, type StorageAdapter, type StoredObject } from "@/lib/storage-types";

let api: UTApi | null = null;

function client(): UTApi {
  if (api) return api;
  const token = process.env.UPLOADTHING_TOKEN?.trim();
  if (!token) {
    throw new Error(
      "UPLOADTHING_TOKEN is not set. Copy it from the API Keys tab at uploadthing.com, " +
        "or set STORAGE_PROVIDER to one of r2, s3, cloudinary or vercel-blob.",
    );
  }
  api = new UTApi({ token });
  return api;
}

export const adapter: StorageAdapter = {
  async put(input: PutInput): Promise<StoredObject> {
    const bytes = await toBytes(input.body);
    const name = basename(input.key);
    const file = new File([bytes], name, {
      type: input.contentType ?? "application/octet-stream",
    });

    const result = await client().uploadFiles(file);
    if (result.error) {
      throw new Error(`UploadThing upload failed: ${result.error.message}`);
    }

    return {
      key: result.data.key,
      url: result.data.ufsUrl,
      size: result.data.size,
      contentType: result.data.type,
    };
  },

  async remove(key: string): Promise<void> {
    await client().deleteFiles(key);
  },

  publicUrl(key: string): string {
    // UploadThing serves from its own CDN host, keyed by file key.
    return `https://utfs.io/f/${key}`;
  },
};

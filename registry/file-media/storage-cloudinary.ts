/**
 * Cloudinary.
 *
 * The one backend here that transforms as well as stores: resize, format and
 * quality go in the URL. Worth choosing when the project serves user images at
 * several sizes, since the alternative is generating those yourself.
 *
 * Two things differ from the others. It mints its own public_id, so the key you
 * pass is a hint and the returned key is authoritative. And `remove` has to
 * know the resource type: an image and a video with the same id are different
 * objects, so the type is encoded into the key as "image/folder/name".
 *
 * Env:
 *   CLOUDINARY_CLOUD_NAME
 *   CLOUDINARY_API_KEY
 *   CLOUDINARY_API_SECRET
 */

import { v2 as cloudinary } from "cloudinary";

import { toBytes, type PutInput, type StorageAdapter, type StoredObject } from "@/lib/storage-types";

let configured = false;

function client() {
  if (configured) return cloudinary;

  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const api_key = process.env.CLOUDINARY_API_KEY?.trim();
  const api_secret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!cloud_name || !api_key || !api_secret) {
    throw new Error(
      "CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET must all " +
        "be set to use Cloudinary.",
    );
  }

  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
  configured = true;
  return cloudinary;
}

/** "image/avatars/u1" splits into the resource type and the public id. */
function splitKey(key: string): { resourceType: "image" | "video" | "raw"; publicId: string } {
  const slash = key.indexOf("/");
  const head = slash > 0 ? key.slice(0, slash) : "";
  if (head === "image" || head === "video" || head === "raw") {
    return { resourceType: head, publicId: key.slice(slash + 1) };
  }
  // A key that was not produced by this adapter: assume an image, which is
  // what Cloudinary itself assumes when the type is omitted.
  return { resourceType: "image", publicId: key };
}

export const adapter: StorageAdapter = {
  async put(input: PutInput): Promise<StoredObject> {
    const bytes = await toBytes(input.body);

    // upload() takes a data URI for in-memory bytes. The alternative,
    // upload_stream, is callback-based and buys nothing here.
    const contentType = input.contentType ?? "application/octet-stream";
    const dataUri = `data:${contentType};base64,${Buffer.from(bytes).toString("base64")}`;

    const result = await client().uploader.upload(dataUri, {
      public_id: input.key.replace(/\.[^./]+$/, ""),
      resource_type: "auto",
      overwrite: true,
    });

    return {
      // Prefixed with the resource type, because remove() needs it later.
      key: `${result.resource_type}/${result.public_id}`,
      url: result.secure_url,
      size: result.bytes,
      contentType,
    };
  },

  async remove(key: string): Promise<void> {
    const { resourceType, publicId } = splitKey(key);
    await client().uploader.destroy(publicId, { resource_type: resourceType });
  },

  publicUrl(key: string): string {
    const { resourceType, publicId } = splitKey(key);
    return client().url(publicId, { resource_type: resourceType, secure: true });
  },
};

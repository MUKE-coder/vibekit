/**
 * The contract every storage adapter implements.
 *
 * Kept in its own file so an adapter can import the types without importing
 * `@/lib/storage`, which would be a cycle: storage imports the adapters.
 */

export type StoredObject = {
  /**
   * The provider's own identifier, which is what `remove` takes. This is NOT
   * always the key you asked for: UploadThing and Cloudinary mint their own, so
   * persist this value rather than reconstructing it later.
   */
  key: string;
  /** The URL to serve the object from. */
  url: string;
  /** Bytes stored, as the provider reports them. */
  size: number;
  /** Content type as stored, which may be sniffed rather than the one sent. */
  contentType: string;
};

export type PutInput = {
  /**
   * The desired key, such as `avatars/user_123.webp`. Honoured by R2, S3 and
   * Vercel Blob; treated as a hint by UploadThing and Cloudinary.
   */
  key: string;
  body: ArrayBuffer | Uint8Array | Blob;
  contentType?: string;
};

export interface StorageAdapter {
  put(input: PutInput): Promise<StoredObject>;
  remove(key: string): Promise<void>;
  publicUrl(key: string): string;
}

/**
 * Normalises the three accepted body shapes to the one the SDKs want.
 *
 * The return type is narrowed to Uint8Array<ArrayBuffer> rather than plain
 * Uint8Array, because a Uint8Array can also be a view over a SharedArrayBuffer,
 * and neither the Blob constructor nor the AWS SDK accepts one. The buffer is
 * reused when it is already a plain ArrayBuffer, so the common path does not
 * copy the upload.
 */
export async function toBytes(body: PutInput["body"]): Promise<Uint8Array<ArrayBuffer>> {
  if (body instanceof Uint8Array) {
    return body.buffer instanceof ArrayBuffer
      ? (body as Uint8Array<ArrayBuffer>)
      : new Uint8Array(body);
  }
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  return new Uint8Array(await body.arrayBuffer());
}

/** The last path segment, for providers that want a filename. */
export function basename(key: string): string {
  const parts = key.split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : key;
}

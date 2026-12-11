/**
 * Cloudflare R2.
 *
 * S3-compatible, so it uses the same SDK, with two differences that matter:
 * the endpoint is per-account, and the region must be the literal string
 * "auto". Sending a real region to R2 produces a signature error that reads as
 * if the credentials are wrong.
 *
 * R2 buckets have no public URL unless you attach a custom domain or enable
 * the r2.dev subdomain, which is why R2_PUBLIC_BASE_URL is required for
 * publicUrl rather than being guessed.
 *
 * Env:
 *   R2_ACCOUNT_ID          from the Cloudflare dashboard URL
 *   R2_BUCKET              the bucket name
 *   R2_ACCESS_KEY_ID       an R2 API token
 *   R2_SECRET_ACCESS_KEY
 *   R2_PUBLIC_BASE_URL     your custom domain or r2.dev subdomain
 */

import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { toBytes, type PutInput, type StorageAdapter, type StoredObject } from "@/lib/storage-types";

let client: S3Client | null = null;

function r2(): S3Client {
  if (client) return client;

  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY must all be set to " +
        "use R2.",
    );
  }

  client = new S3Client({
    // Not a real AWS region. R2 requires this exact value.
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  return client;
}

function bucket(): string {
  const name = process.env.R2_BUCKET?.trim();
  if (!name) throw new Error("R2_BUCKET is not set.");
  return name;
}

export const adapter: StorageAdapter = {
  async put(input: PutInput): Promise<StoredObject> {
    const bytes = await toBytes(input.body);
    const contentType = input.contentType ?? "application/octet-stream";

    await r2().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: input.key,
        Body: bytes,
        ContentType: contentType,
      }),
    );

    return { key: input.key, url: adapter.publicUrl(input.key), size: bytes.byteLength, contentType };
  },

  async remove(key: string): Promise<void> {
    await r2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  },

  publicUrl(key: string): string {
    const base = process.env.R2_PUBLIC_BASE_URL?.trim();
    if (!base) {
      throw new Error(
        "R2_PUBLIC_BASE_URL is not set. An R2 bucket has no public URL until you " +
          "attach a custom domain or enable its r2.dev subdomain, so one cannot be " +
          "guessed from the bucket name.",
      );
    }
    return `${base.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`;
  },
};

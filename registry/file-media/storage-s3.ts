/**
 * Amazon S3.
 *
 * Honours the key you pass. Objects are private by default: this adapter does
 * not set an ACL, because public-read ACLs are rejected outright on buckets
 * created since 2023 and setting one is the most common reason an upload that
 * worked in a tutorial fails on a new bucket. Serve private objects through the
 * `signed-url` primitive, or put CloudFront in front and set S3_PUBLIC_BASE_URL.
 *
 * Env:
 *   AWS_REGION              e.g. eu-west-1
 *   S3_BUCKET               the bucket name
 *   AWS_ACCESS_KEY_ID       omit both keys to use the instance role
 *   AWS_SECRET_ACCESS_KEY
 *   S3_PUBLIC_BASE_URL      optional CDN origin, for publicUrl()
 */

import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { toBytes, type PutInput, type StorageAdapter, type StoredObject } from "@/lib/storage-types";

let client: S3Client | null = null;

function s3(): S3Client {
  if (client) return client;

  const region = process.env.AWS_REGION?.trim();
  if (!region) throw new Error("AWS_REGION is not set.");

  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();

  client = new S3Client({
    region,
    // Omitted entirely when absent, so the SDK falls back to the instance role
    // rather than sending empty credentials and failing with a signature error.
    ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
  });
  return client;
}

function bucket(): string {
  const name = process.env.S3_BUCKET?.trim();
  if (!name) throw new Error("S3_BUCKET is not set.");
  return name;
}

export const adapter: StorageAdapter = {
  async put(input: PutInput): Promise<StoredObject> {
    const bytes = await toBytes(input.body);
    const contentType = input.contentType ?? "application/octet-stream";

    await s3().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: input.key,
        Body: bytes,
        ContentType: contentType,
      }),
    );

    return {
      key: input.key,
      url: adapter.publicUrl(input.key),
      size: bytes.byteLength,
      contentType,
    };
  },

  async remove(key: string): Promise<void> {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  },

  publicUrl(key: string): string {
    const base = process.env.S3_PUBLIC_BASE_URL?.trim();
    const path = key.replace(/^\/+/, "");
    if (base) return `${base.replace(/\/+$/, "")}/${path}`;
    return `https://${bucket()}.s3.${process.env.AWS_REGION}.amazonaws.com/${path}`;
  },
};

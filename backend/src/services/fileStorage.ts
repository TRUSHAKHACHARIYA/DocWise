import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env";
import crypto from "crypto";

const isAwsEndpoint = env.S3_ENDPOINT.includes("amazonaws.com");

export const s3Client = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  },
  // Ensure path style is used if using non-AWS endpoints like R2 or localstack
  forcePathStyle: !isAwsEndpoint,
  // AWS SDK v3.729+ adds CRC32 checksum headers to every upload by default.
  // Several S3-compatible stores (e.g. Backblaze B2) reject those, so uploads
  // failed instantly with "File upload failed". Only send checksums when the
  // operation requires them, unless this really is AWS S3.
  ...(isAwsEndpoint ? {} : {
    requestChecksumCalculation: "WHEN_REQUIRED" as const,
    responseChecksumValidation: "WHEN_REQUIRED" as const,
  }),
});

export const uploadFile = async (
  buffer: Buffer, 
  mimetype: string, 
  originalName: string, 
  userId: string
): Promise<{ key: string }> => {
  const fileExtension = originalName.split(".").pop();
  const fileHash = crypto.randomBytes(16).toString("hex");
  const key = `users/${userId}/documents/${fileHash}.${fileExtension}`;

  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
    Body: buffer,
    ContentType: mimetype,
  });

  await s3Client.send(command);
  return { key };
};

export const getFileUrl = async (key: string): Promise<string> => {
  const command = new GetObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
  });

  // Presign URL valid for 1 hour
  return getSignedUrl(s3Client, command, { expiresIn: 3600 });
};

export const deleteFile = async (key: string): Promise<void> => {
  const command = new DeleteObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
  });

  await s3Client.send(command);
};

/** Read a stored file back (used by the ingestion worker). */
export const downloadFile = async (key: string): Promise<Buffer> => {
  const res = await s3Client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: key }));
  if (!res.Body) throw new Error(`Stored file is empty: ${key}`);
  return Buffer.from(await res.Body.transformToByteArray());
};

/** Temporary link to a user's profile picture, or null if they have none. */
export const getAvatarUrl = async (avatarKey: string | null | undefined): Promise<string | null> => {
  if (!avatarKey) return null;
  try {
    return await getFileUrl(avatarKey);
  } catch {
    return null;
  }
};

export const uploadAvatar = async (buffer: Buffer, mimetype: string, userId: string): Promise<string> => {
  const ext = mimetype === 'image/png' ? 'png' : mimetype === 'image/webp' ? 'webp' : 'jpg';
  const key = `avatars/${userId}/${crypto.randomBytes(8).toString('hex')}.${ext}`;
  await s3Client.send(new PutObjectCommand({
    Bucket: env.S3_BUCKET_NAME, Key: key, Body: buffer, ContentType: mimetype, CacheControl: 'private, max-age=3600',
  }));
  return key;
};

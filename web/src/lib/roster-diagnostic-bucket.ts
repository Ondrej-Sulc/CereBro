import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

// Explicit server-only credentials. Never fall back to another service's AWS account.
function configuration() {
  const bucket = process.env.ROSTER_DIAGNOSTICS_BUCKET?.trim();
  const endpoint = process.env.ROSTER_DIAGNOSTICS_ENDPOINT?.trim();
  const region = process.env.ROSTER_DIAGNOSTICS_REGION?.trim();
  const accessKeyId = process.env.ROSTER_DIAGNOSTICS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.ROSTER_DIAGNOSTICS_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !endpoint || !region || !accessKeyId || !secretAccessKey) return;
  if (!URL.canParse(endpoint) || new URL(endpoint).protocol !== "https:") return;
  return { bucket, endpoint, region, credentials: { accessKeyId, secretAccessKey } };
}

export function diagnosticBucketConfigured() {
  return Boolean(configuration());
}

let client: S3Client | undefined;
function object(id: string) {
  const config = configuration();
  if (!config) throw new Error("Roster diagnostic storage unavailable");
  const { bucket, ...options } = config;
  client ??= new S3Client({ ...options, maxAttempts: 2, requestChecksumCalculation: "WHEN_REQUIRED" });
  return { client, key: { Bucket: bucket, Key: `roster-diagnostics/${id}.webp` } };
}

export async function uploadDiagnostic(id: string, image: Buffer) {
  const { client, key } = object(id);
  await client.send(new PutObjectCommand({
    ...key, Body: image, ContentType: "image/webp", CacheControl: "private, no-store",
  }), { abortSignal: AbortSignal.timeout(30_000) });
}

export async function downloadDiagnostic(id: string) {
  const { client, key } = object(id);
  try {
    const result = await client.send(new GetObjectCommand(key), { abortSignal: AbortSignal.timeout(30_000) });
    return await result.Body?.transformToByteArray();
  } catch (error) {
    if (error instanceof Error && error.name === "NoSuchKey") return;
    throw error;
  }
}

export async function deleteDiagnosticObject(id: string) {
  const { client, key } = object(id);
  await client.send(new DeleteObjectCommand(key), { abortSignal: AbortSignal.timeout(10_000) });
}

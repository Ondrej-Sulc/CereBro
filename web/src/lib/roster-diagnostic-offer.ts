import { createHmac, timingSafeEqual } from "node:crypto";
import { diagnosticConsent, type DiagnosticOffer } from "./roster-diagnostics";

// The browser holds the offer and the original compressed file. Neither a
// fingerprint nor a second copy needs to be stored before the player opts in.
export function diagnosticOffer(ownerId: string, uploadId: string, imageIndex: number,
  reason: DiagnosticOffer["reason"], image: Buffer): DiagnosticOffer | undefined {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) return;
  const signature = createHmac("sha256", secret)
    .update(JSON.stringify([diagnosticConsent, ownerId, uploadId, imageIndex, reason]))
    .update(image).digest("base64url");
  return { uploadId, imageIndex, reason, signature };
}

export function matchesDiagnosticOffer(ownerId: string, offer: DiagnosticOffer, image: Buffer) {
  const expected = diagnosticOffer(ownerId, offer.uploadId, offer.imageIndex, offer.reason, image);
  if (!expected) return false;
  const actual = Buffer.from(offer.signature);
  const valid = Buffer.from(expected.signature);
  return actual.length === valid.length && timingSafeEqual(actual, valid);
}

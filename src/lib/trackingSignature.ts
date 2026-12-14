import crypto from "crypto";

function getTrackingSecret(): string {
  return (
    process.env.JWT_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.CONTROL_ENCRYPTION_KEY ||
    "publishflow-tracking-hmac-fallback"
  );
}

export function signTrackingParams(parts: Array<string | null | undefined>): string {
  const payload = parts.map((p) => String(p || "")).join("|");
  return crypto.createHmac("sha256", getTrackingSecret()).update(payload).digest("hex").slice(0, 24);
}

export function verifyTrackingSignature(
  parts: Array<string | null | undefined>,
  providedSig: string | null | undefined
): boolean {
  if (!providedSig) return false;
  const expected = signTrackingParams(parts);
  if (providedSig.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expected));
  } catch {
    return false;
  }
}

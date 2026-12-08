import crypto from "crypto";

const RAW_SECRET =
  process.env.CONTROL_ENCRYPTION_KEY ||
  process.env.JWT_SECRET ||
  "omnipublish-control-vault-key-change-in-production-2026";

function getKeyBuffer(): Buffer {
  return crypto.createHash("sha256").update(RAW_SECRET).digest();
}

export function encryptSecret(plaintext: string): string {
  const clean = String(plaintext || "");
  if (!clean) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(stored: string | null | undefined): string {
  const raw = String(stored || "");
  if (!raw) return "";
  if (!raw.startsWith("enc:v1:")) return raw;
  const parts = raw.split(":");
  if (parts.length !== 5) return "";
  try {
    const iv = Buffer.from(parts[2], "base64");
    const tag = Buffer.from(parts[3], "base64");
    const payload = Buffer.from(parts[4], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getKeyBuffer(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(payload), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function maskDatabaseUrl(dbUrl: string | null | undefined): string {
  const raw = String(dbUrl || "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const dbName = u.pathname?.replace(/^\//, "") || "postgres";
    const userHint = u.username ? `${u.username.slice(0, 2)}***@` : "";
    return `${u.protocol}//${userHint}${u.hostname}${u.port ? `:${u.port}` : ""}/${dbName}`;
  } catch {
    return "postgres://***@external-db";
  }
}

export function maskKey(key: string | null | undefined): string {
  const raw = String(key || "").trim();
  if (!raw) return "";
  if (raw.length <= 8) return "••••••••";
  return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
}

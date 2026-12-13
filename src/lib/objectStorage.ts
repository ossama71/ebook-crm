import crypto from "crypto";
import path from "path";
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import {
  getDecryptedTenantStorageConfig,
  getTenantById,
  TenantStorageConfig,
} from "./masterDb";
import { getCurrentTenantId } from "./tenantContext";

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function encodeS3Key(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

async function signedS3Request(params: {
  config: TenantStorageConfig;
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  objectKey: string;
  body?: Buffer;
  contentType?: string;
}): Promise<Response> {
  const { config, method, objectKey, body, contentType } = params;
  const endpointClean = config.endpoint.trim().replace(/\/+$/, "");
  const endpointUrl = new URL(endpointClean);
  const host = endpointUrl.host;
  const basePath = endpointUrl.pathname.replace(/\/+$/, "");
  const cleanBucket = config.bucket.trim().replace(/^\/+|\/+$/g, "");
  const cleanKey = objectKey.replace(/^\/+/, "");
  const canonicalUri = `${basePath}/${encodeURIComponent(cleanBucket)}/${encodeS3Key(cleanKey)}`;
  const targetUrl = `${endpointUrl.origin}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = (config.region || "auto").trim() || "auto";
  const payloadHash = body ? sha256Hex(body) : sha256Hex("");

  const headersMap: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (contentType && method === "PUT") {
    headersMap["content-type"] = contentType;
  }

  const sortedHeaderKeys = Object.keys(headersMap).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersMap[k]}\n`).join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${config.secretAccessKey.trim()}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId.trim()}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(targetUrl, {
    method,
    headers: {
      ...headersMap,
      Authorization: authorization,
    },
    body: method === "PUT" && body ? new Uint8Array(body) : undefined,
  });
}

export async function testS3BucketConnection(config: TenantStorageConfig): Promise<{
  success: boolean;
  error?: string;
}> {
  if (!config.endpoint || !config.bucket || !config.accessKeyId || !config.secretAccessKey) {
    return {
      success: false,
      error: "Endpoint, Bucket Name, Access Key ID, and Secret Access Key are required.",
    };
  }

  const probeKey = `_crm_healthcheck_${Date.now()}.txt`;
  const probeBody = Buffer.from("omnipublish-storage-probe", "utf8");

  try {
    const putRes = await signedS3Request({
      config,
      method: "PUT",
      objectKey: probeKey,
      body: probeBody,
      contentType: "text/plain",
    });

    if (!putRes.ok) {
      const txt = await putRes.text().catch(() => "");
      return {
        success: false,
        error: `Bucket write failed (HTTP ${putRes.status}). Check bucket name, permissions, and endpoint URL.${
          txt.includes("SignatureDoesNotMatch") ? " Verify Secret Access Key and Region." : ""
        }`,
      };
    }

    const getRes = await signedS3Request({
      config,
      method: "GET",
      objectKey: probeKey,
    });
    if (!getRes.ok) {
      return {
        success: false,
        error: `Bucket read failed (HTTP ${getRes.status}). Verify read permission.`,
      };
    }

    await signedS3Request({
      config,
      method: "DELETE",
      objectKey: probeKey,
    }).catch(() => {});

    return { success: true };
  } catch (err) {
    console.error("[S3 Storage Test Error]:", err);
    return {
      success: false,
      error: "Could not reach the storage endpoint. Verify the endpoint URL and network connectivity.",
    };
  }
}

async function resolveStorageConfigForTenant(
  tenantId?: string | null
): Promise<TenantStorageConfig | null> {
  const effectiveTenant = tenantId || getCurrentTenantId();
  if (!effectiveTenant) return null;
  const tenant = await getTenantById(effectiveTenant).catch(() => null);
  if (!tenant) return null;
  return getDecryptedTenantStorageConfig(tenant);
}

export async function saveUploadedObject(params: {
  tenantId?: string | null;
  fileName: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{
  url: string;
  storedFileName: string;
  provider: "byo_s3" | "local";
}> {
  const effectiveTenant = params.tenantId || getCurrentTenantId();
  const s3Config = await resolveStorageConfigForTenant(effectiveTenant);

  if (s3Config && effectiveTenant) {
    const objectKey = `tenants/${effectiveTenant}/uploads/${params.fileName}`;
    const res = await signedS3Request({
      config: s3Config,
      method: "PUT",
      objectKey,
      body: params.buffer,
      contentType: params.contentType || "application/octet-stream",
    });
    if (!res.ok) {
      throw new Error(`External bucket upload failed (HTTP ${res.status}). Check your Storage Settings.`);
    }
    return {
      url: `/api/uploads/${params.fileName}?tenant=${encodeURIComponent(effectiveTenant)}`,
      storedFileName: params.fileName,
      provider: "byo_s3",
    };
  }

  // Private / isolated disk folder outside `public/` so unauthenticated static paths cannot bypass /api/uploads
  const subDir =
    effectiveTenant && effectiveTenant !== "omni-tenant-01"
      ? path.join(process.cwd(), "storage", "uploads", "tenants", effectiveTenant)
      : path.join(process.cwd(), "storage", "uploads");
  await mkdir(subDir, { recursive: true });
  await writeFile(path.join(subDir, params.fileName), params.buffer);

  return {
    url: effectiveTenant && effectiveTenant !== "omni-tenant-01"
      ? `/api/uploads/${params.fileName}?tenant=${encodeURIComponent(effectiveTenant)}`
      : `/api/uploads/${params.fileName}`,
    storedFileName: params.fileName,
    provider: "local",
  };
}

export async function readUploadedObject(params: {
  tenantId?: string | null;
  fileName: string;
}): Promise<Buffer> {
  const safeName = path.basename(params.fileName.split("?")[0]);
  const effectiveTenant = params.tenantId || getCurrentTenantId();
  const s3Config = await resolveStorageConfigForTenant(effectiveTenant);

  if (s3Config && effectiveTenant) {
    const objectKey = `tenants/${effectiveTenant}/uploads/${safeName}`;
    const res = await signedS3Request({
      config: s3Config,
      method: "GET",
      objectKey,
    });
    if (res.ok) {
      const ab = await res.arrayBuffer();
      return Buffer.from(ab);
    }
  }

  const candidatePaths =
    effectiveTenant && effectiveTenant !== "omni-tenant-01"
      ? [
          path.join(process.cwd(), "storage", "uploads", "tenants", effectiveTenant, safeName),
          path.join(process.cwd(), "public", "uploads", "tenants", effectiveTenant, safeName),
        ]
      : [
          path.join(process.cwd(), "storage", "uploads", safeName),
          path.join(process.cwd(), "public", "uploads", safeName),
        ];

  let lastErr: unknown = null;
  for (const diskPath of candidatePaths) {
    try {
      return await readFile(diskPath);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Uploaded file not found");
}

export async function deleteUploadedObject(params: {
  tenantId?: string | null;
  fileName: string;
}): Promise<void> {
  const safeName = path.basename(params.fileName.split("?")[0]);
  if (!safeName) return;
  const effectiveTenant = params.tenantId || getCurrentTenantId();
  const s3Config = await resolveStorageConfigForTenant(effectiveTenant);

  if (s3Config && effectiveTenant) {
    const objectKey = `tenants/${effectiveTenant}/uploads/${safeName}`;
    await signedS3Request({
      config: s3Config,
      method: "DELETE",
      objectKey,
    }).catch(() => {});
  }

  const candidatePaths =
    effectiveTenant && effectiveTenant !== "omni-tenant-01"
      ? [
          path.join(process.cwd(), "storage", "uploads", "tenants", effectiveTenant, safeName),
          path.join(process.cwd(), "public", "uploads", "tenants", effectiveTenant, safeName),
        ]
      : [
          path.join(process.cwd(), "storage", "uploads", safeName),
          path.join(process.cwd(), "public", "uploads", safeName),
        ];

  for (const diskPath of candidatePaths) {
    await unlink(diskPath).catch(() => {});
  }
}

import { PrismaClient } from "@prisma/client";
import { PrismaClient as PgPrismaClient } from "@prisma/tenant-pg";
import { getDecryptedTenantDatabaseUrl, getTenantById } from "./masterDb";
import {
  ensureManagedTenantSchemaUpToDate,
  ensureTenantSchemaUpToDate,
  getManagedTenantSchemaName,
  invalidateVerifiedSchemaCache,
} from "./schemaMigrator";

export class TenantSuspendedError extends Error {
  constructor(message = "This agency workspace is currently suspended. Please contact billing support.") {
    super(message);
    this.name = "TenantSuspendedError";
  }
}

export class TenantDatabaseError extends Error {
  constructor(message = "Unable to connect to the workspace database. Please verify database settings.") {
    super(message);
    this.name = "TenantDatabaseError";
  }
}

interface CachedClientEntry {
  client: any;
  dbHash: string;
  lastUsedAt: number;
}

const MAX_CACHED_CLIENTS = 35;
const IDLE_TTL_MS = 15 * 60 * 1000;

const globalForTenantDb = globalThis as unknown as {
  __omniDefaultClient?: any;
  __omniTenantClients?: Map<string, CachedClientEntry>;
  __omniTenantDbCleanupStarted?: boolean;
};

const tenantClientMap =
  globalForTenantDb.__omniTenantClients || new Map<string, CachedClientEntry>();
globalForTenantDb.__omniTenantClients = tenantClientMap;

if (!globalForTenantDb.__omniTenantDbCleanupStarted) {
  globalForTenantDb.__omniTenantDbCleanupStarted = true;
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of tenantClientMap.entries()) {
      if (now - entry.lastUsedAt > IDLE_TTL_MS) {
        tenantClientMap.delete(key);
        entry.client?.$disconnect?.().catch(() => {});
      }
    }
  }, 5 * 60 * 1000);
  if (typeof timer.unref === "function") timer.unref();
}

export function normalizePostgresConnectionUrl(rawUrl: string, schemaName?: string): string {
  const trimmed = String(rawUrl || "").trim();
  try {
    const u = new URL(trimmed);
    if (!u.searchParams.has("connection_limit")) {
      u.searchParams.set("connection_limit", "5");
    }
    if (schemaName) {
      u.searchParams.set("schema", schemaName);
    }
    const isLocal =
      u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (!isLocal && !u.searchParams.has("sslmode")) {
      u.searchParams.set("sslmode", "require");
    }
    return u.toString();
  } catch {
    return trimmed;
  }
}

export function getDefaultPrismaClient(): PrismaClient {
  if (!globalForTenantDb.__omniDefaultClient) {
    const envUrl = process.env.DATABASE_URL || "";
    const isPostgres =
      envUrl.startsWith("postgres://") || envUrl.startsWith("postgresql://");

    if (isPostgres) {
      globalForTenantDb.__omniDefaultClient = new PgPrismaClient({
        datasources: { db: { url: normalizePostgresConnectionUrl(envUrl) } },
        log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
      });
    } else {
      globalForTenantDb.__omniDefaultClient = new PrismaClient({
        log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
      });
    }
  }
  return globalForTenantDb.__omniDefaultClient as PrismaClient;
}

async function getIsolatedManagedClient(tenantId: string): Promise<PrismaClient> {
  const envUrl = (process.env.DATABASE_URL || "").trim();
  const isPostgres =
    envUrl.startsWith("postgres://") || envUrl.startsWith("postgresql://");

  if (!isPostgres || !tenantId || tenantId === "omni-tenant-01") {
    return getDefaultPrismaClient();
  }

  const schemaName = getManagedTenantSchemaName(tenantId);
  const migRes = await ensureManagedTenantSchemaUpToDate(envUrl, tenantId);
  if (!migRes.success) {
    throw new TenantDatabaseError(
      migRes.error || "Unable to initialize isolated workspace schema."
    );
  }

  const cacheKey = `managed:${tenantId}`;
  const cached = tenantClientMap.get(cacheKey);
  if (cached && cached.dbHash === schemaName) {
    cached.lastUsedAt = Date.now();
    return cached.client as PrismaClient;
  }

  if (cached) {
    await cached.client?.$disconnect?.().catch(() => {});
    tenantClientMap.delete(cacheKey);
  }

  if (tenantClientMap.size >= MAX_CACHED_CLIENTS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of tenantClientMap.entries()) {
      if (v.lastUsedAt < oldestTime) {
        oldestTime = v.lastUsedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      const evicted = tenantClientMap.get(oldestKey);
      tenantClientMap.delete(oldestKey);
      evicted?.client?.$disconnect?.().catch(() => {});
    }
  }

  const normalizedUrl = normalizePostgresConnectionUrl(envUrl, schemaName);
  const pgClient = new PgPrismaClient({
    datasources: { db: { url: normalizedUrl } },
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

  tenantClientMap.set(cacheKey, {
    client: pgClient,
    dbHash: schemaName,
    lastUsedAt: Date.now(),
  });

  return pgClient as unknown as PrismaClient;
}

export async function disconnectTenantClient(tenantId: string): Promise<void> {
  for (const key of [tenantId, `managed:${tenantId}`]) {
    const existing = tenantClientMap.get(key);
    if (existing) {
      tenantClientMap.delete(key);
      await existing.client?.$disconnect?.().catch(() => {});
    }
  }
  invalidateVerifiedSchemaCache(tenantId);
  invalidateVerifiedSchemaCache(`managed:${tenantId}`);
}

export async function getProvisioningPrismaForTenant(tenantId: string): Promise<PrismaClient> {
  const tenant = tenantId ? await getTenantById(tenantId).catch(() => null) : null;
  if (!tenant) {
    return getIsolatedManagedClient(tenantId);
  }
  if (tenant.dbMode === "byo_postgres" && tenant.encryptedDatabaseUrl) {
    const rawDbUrl = getDecryptedTenantDatabaseUrl(tenant);
    if (!rawDbUrl) {
      throw new TenantDatabaseError("External database credentials could not be read.");
    }
    const migRes = await ensureTenantSchemaUpToDate(tenant, false);
    if (!migRes.success) {
      throw new TenantDatabaseError(migRes.error || "Unable to synchronize workspace database schema.");
    }
    const dbHash = tenant.encryptedDatabaseUrl;
    const cached = tenantClientMap.get(tenant.id);
    if (cached && cached.dbHash === dbHash) {
      cached.lastUsedAt = Date.now();
      return cached.client as PrismaClient;
    }
    const normalizedUrl = normalizePostgresConnectionUrl(rawDbUrl);
    const pgClient = new PgPrismaClient({
      datasources: { db: { url: normalizedUrl } },
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
    tenantClientMap.set(tenant.id, {
      client: pgClient,
      dbHash,
      lastUsedAt: Date.now(),
    });
    return pgClient as unknown as PrismaClient;
  }
  return getIsolatedManagedClient(tenant.id);
}

export async function getPrismaForTenant(tenantId?: string | null): Promise<PrismaClient> {
  if (!tenantId || tenantId === "omni-tenant-01") {
    const maybeTenant = tenantId ? await getTenantById(tenantId).catch(() => null) : null;
    if (!maybeTenant) {
      return getDefaultPrismaClient();
    }
  }

  const tenant = tenantId ? await getTenantById(tenantId) : null;
  if (!tenant) {
    return getDefaultPrismaClient();
  }

  if (tenant.status === "suspended") {
    throw new TenantSuspendedError(
      `Workspace "${tenant.name}" is currently suspended. Please contact your provider to reactivate access.`
    );
  }

  if (tenant.status === "pending_setup") {
    throw new TenantSuspendedError(
      `Workspace "${tenant.name}" is awaiting administrator approval before activation.`
    );
  }

  if (tenant.dbMode !== "byo_postgres" || !tenant.encryptedDatabaseUrl) {
    return getIsolatedManagedClient(tenant.id);
  }

  const rawDbUrl = getDecryptedTenantDatabaseUrl(tenant);
  if (!rawDbUrl) {
    throw new TenantDatabaseError(
      "External database credentials could not be read. Please reconnect your database in Settings -> Data & Storage."
    );
  }

  // Just-in-time auto-migration if a software update shipped new tables/columns
  const migRes = await ensureTenantSchemaUpToDate(tenant, false);
  if (!migRes.success) {
    throw new TenantDatabaseError(
      migRes.error || "Unable to synchronize workspace database schema."
    );
  }

  const dbHash = tenant.encryptedDatabaseUrl;
  const cached = tenantClientMap.get(tenant.id);
  if (cached && cached.dbHash === dbHash) {
    cached.lastUsedAt = Date.now();
    return cached.client as PrismaClient;
  }

  if (cached) {
    await cached.client?.$disconnect?.().catch(() => {});
    tenantClientMap.delete(tenant.id);
  }

  // Evict least recently used client if pool cache reaches cap
  if (tenantClientMap.size >= MAX_CACHED_CLIENTS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of tenantClientMap.entries()) {
      if (v.lastUsedAt < oldestTime) {
        oldestTime = v.lastUsedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      const evicted = tenantClientMap.get(oldestKey);
      tenantClientMap.delete(oldestKey);
      evicted?.client?.$disconnect?.().catch(() => {});
    }
  }

  const normalizedUrl = normalizePostgresConnectionUrl(rawDbUrl);
  const pgClient = new PgPrismaClient({
    datasources: { db: { url: normalizedUrl } },
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

  tenantClientMap.set(tenant.id, {
    client: pgClient,
    dbHash,
    lastUsedAt: Date.now(),
  });

  return pgClient as unknown as PrismaClient;
}

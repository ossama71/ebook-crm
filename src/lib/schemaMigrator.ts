import fs from "fs";
import path from "path";
import { Client } from "pg";
import {
  ControlTenant,
  getDecryptedTenantDatabaseUrl,
  listTenants,
  logControlActivity,
  updateTenant,
} from "./masterDb";
import { sanitizeErrorText } from "./errorMessages";

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations_pg");

function discoverMigrationVersions(): string[] {
  try {
    if (!fs.existsSync(MIGRATIONS_DIR)) return ["20261208_001_init"];
    const entries = fs
      .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(MIGRATIONS_DIR, e.name, "migration.sql")))
      .map((e) => e.name)
      .sort();
    return entries.length > 0 ? entries : ["20261208_001_init"];
  } catch {
    return ["20261208_001_init"];
  }
}

export const ALL_MIGRATION_VERSIONS = discoverMigrationVersions();
export const CURRENT_SCHEMA_VERSION = ALL_MIGRATION_VERSIONS[ALL_MIGRATION_VERSIONS.length - 1];

const globalForMigrator = globalThis as unknown as {
  __omniMigrationLocks?: Map<string, Promise<MigrationRunResult>>;
  __omniVerifiedSchema?: Map<string, string>;
};

const migrationLocks =
  globalForMigrator.__omniMigrationLocks || new Map<string, Promise<MigrationRunResult>>();
const verifiedSchemaCache =
  globalForMigrator.__omniVerifiedSchema || new Map<string, string>();
globalForMigrator.__omniMigrationLocks = migrationLocks;
globalForMigrator.__omniVerifiedSchema = verifiedSchemaCache;

export interface MigrationRunResult {
  success: boolean;
  appliedVersions: string[];
  currentVersion: string;
  error?: string;
}

function buildPgClientConfig(rawUrl: string) {
  const isLocal =
    rawUrl.includes("localhost") ||
    rawUrl.includes("127.0.0.1") ||
    rawUrl.includes("sslmode=disable");
  return {
    connectionString: rawUrl,
    connectionTimeoutMillis: 10000,
    statement_timeout: 45000,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  };
}

export async function testPostgresConnection(rawUrl: string): Promise<{
  success: boolean;
  version?: string;
  canCreateTables?: boolean;
  error?: string;
}> {
  const clean = String(rawUrl || "").trim();
  if (!clean.startsWith("postgres://") && !clean.startsWith("postgresql://")) {
    return {
      success: false,
      error: "Please enter a valid PostgreSQL connection URL starting with postgresql:// or postgres://",
    };
  }

  const client = new Client(buildPgClientConfig(clean));
  try {
    await client.connect();
    const res = await client.query("SELECT version()");
    let canCreateTables = true;
    try {
      await client.query(
        "CREATE TABLE IF NOT EXISTS _crm_connection_probe (id INT PRIMARY KEY); DROP TABLE IF EXISTS _crm_connection_probe;"
      );
    } catch {
      canCreateTables = false;
    }
    const verRaw = String(res.rows?.[0]?.version || "PostgreSQL");
    return {
      success: true,
      version: verRaw.split(",")[0],
      canCreateTables,
    };
  } catch (err) {
    return {
      success: false,
      error: sanitizeErrorText(
        err,
        "Unable to connect to the PostgreSQL database. Verify host, username, password, and SSL settings."
      ),
    };
  } finally {
    await client.end().catch(() => {});
  }
}

export function getManagedTenantSchemaName(tenantId: string): string {
  const clean = String(tenantId || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "_")
    .replace(/^_+|_+$/g, "");
  return `t_${clean || "tenant"}`.slice(0, 60);
}

export async function dropManagedTenantSchema(rawUrl: string, tenantId: string): Promise<void> {
  const clean = String(rawUrl || "").trim();
  if (!clean.startsWith("postgres://") && !clean.startsWith("postgresql://")) return;
  if (!tenantId || tenantId === "omni-tenant-01") return;
  const schema = getManagedTenantSchemaName(tenantId);
  const client = new Client(buildPgClientConfig(clean));
  try {
    await client.connect();
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    verifiedSchemaCache.delete(tenantId);
  } catch (err) {
    console.warn(`[Schema Migrator] Failed dropping schema "${schema}":`, err);
  } finally {
    await client.end().catch(() => {});
  }
}

export async function migratePostgresDatabase(
  rawUrl: string,
  targetSchema?: string
): Promise<MigrationRunResult> {
  const clean = String(rawUrl || "").trim();
  if (!clean.startsWith("postgres://") && !clean.startsWith("postgresql://")) {
    return {
      success: false,
      appliedVersions: [],
      currentVersion: CURRENT_SCHEMA_VERSION,
      error: "Invalid PostgreSQL URL.",
    };
  }

  const safeSchema = targetSchema
    ? targetSchema.toLowerCase().replace(/[^a-z0-9_]/g, "")
    : "";

  const client = new Client(buildPgClientConfig(clean));
  const appliedNow: string[] = [];

  try {
    await client.connect();
    // Use per-schema advisory lock key so concurrent managed & BYO migrations never collide
    const lockId = safeSchema ? 8842110 : 8842109;
    await client.query(`SELECT pg_advisory_lock(${lockId})`);

    if (safeSchema) {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${safeSchema}"`);
      await client.query(`SET search_path TO "${safeSchema}"`);
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS "_crm_migrations" (
        "version" TEXT PRIMARY KEY,
        "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRows = await client.query(`SELECT "version" FROM "_crm_migrations"`);
    const alreadyApplied = new Set<string>(appliedRows.rows.map((r) => String(r.version)));

    const versions = discoverMigrationVersions();
    for (const ver of versions) {
      if (alreadyApplied.has(ver)) continue;
      const sqlPath = path.join(MIGRATIONS_DIR, ver, "migration.sql");
      const sql = fs.readFileSync(sqlPath, "utf8");
      await client.query("BEGIN");
      try {
        if (safeSchema) {
          await client.query(`SET LOCAL search_path TO "${safeSchema}"`);
        }
        await client.query(sql);
        await client.query(
          `INSERT INTO "_crm_migrations" ("version") VALUES ($1) ON CONFLICT ("version") DO NOTHING`,
          [ver]
        );
        await client.query("COMMIT");
        appliedNow.push(ver);
      } catch (migErr) {
        await client.query("ROLLBACK").catch(() => {});
        throw migErr;
      }
    }

    return {
      success: true,
      appliedVersions: appliedNow,
      currentVersion: versions[versions.length - 1] || CURRENT_SCHEMA_VERSION,
    };
  } catch (err) {
    console.error("[Schema Migrator Error]:", err);
    return {
      success: false,
      appliedVersions: appliedNow,
      currentVersion: CURRENT_SCHEMA_VERSION,
      error: sanitizeErrorText(
        err,
        "Failed to apply schema updates to PostgreSQL database. Check DB user CREATE/ALTER permissions."
      ),
    };
  } finally {
    const lockId = safeSchema ? 8842110 : 8842109;
    await client.query(`SELECT pg_advisory_unlock(${lockId})`).catch(() => {});
    await client.end().catch(() => {});
  }
}

export async function ensureManagedTenantSchemaUpToDate(
  rawUrl: string,
  tenantId: string
): Promise<MigrationRunResult> {
  if (!tenantId || tenantId === "omni-tenant-01") {
    return {
      success: true,
      appliedVersions: [],
      currentVersion: CURRENT_SCHEMA_VERSION,
    };
  }
  const cacheKey = `managed:${tenantId}`;
  if (verifiedSchemaCache.get(cacheKey) === CURRENT_SCHEMA_VERSION) {
    return {
      success: true,
      appliedVersions: [],
      currentVersion: CURRENT_SCHEMA_VERSION,
    };
  }
  const inFlight = migrationLocks.get(cacheKey);
  if (inFlight) return inFlight;

  const job = (async () => {
    const schema = getManagedTenantSchemaName(tenantId);
    const res = await migratePostgresDatabase(rawUrl, schema);
    if (res.success) {
      verifiedSchemaCache.set(cacheKey, res.currentVersion);
    }
    return res;
  })();

  migrationLocks.set(cacheKey, job);
  try {
    return await job;
  } finally {
    migrationLocks.delete(cacheKey);
  }
}

export function invalidateVerifiedSchemaCache(tenantId?: string) {
  if (tenantId) verifiedSchemaCache.delete(tenantId);
  else verifiedSchemaCache.clear();
}

export async function ensureTenantSchemaUpToDate(
  tenant: ControlTenant,
  force = false
): Promise<MigrationRunResult> {
  if (tenant.dbMode !== "byo_postgres" || !tenant.encryptedDatabaseUrl) {
    return {
      success: true,
      appliedVersions: [],
      currentVersion: CURRENT_SCHEMA_VERSION,
    };
  }

  if (
    !force &&
    verifiedSchemaCache.get(tenant.id) === CURRENT_SCHEMA_VERSION &&
    tenant.schemaVersion === CURRENT_SCHEMA_VERSION &&
    tenant.migrationStatus === "synced"
  ) {
    return {
      success: true,
      appliedVersions: [],
      currentVersion: CURRENT_SCHEMA_VERSION,
    };
  }

  const inFlight = migrationLocks.get(tenant.id);
  if (inFlight) {
    return inFlight;
  }

  const job = (async (): Promise<MigrationRunResult> => {
    const dbUrl = getDecryptedTenantDatabaseUrl(tenant);
    if (!dbUrl) {
      const errMsg = "Database connection string is missing or could not be decrypted.";
      await updateTenant(tenant.id, {
        migrationStatus: "error",
        lastMigrationError: errMsg,
      });
      return {
        success: false,
        appliedVersions: [],
        currentVersion: CURRENT_SCHEMA_VERSION,
        error: errMsg,
      };
    }

    const res = await migratePostgresDatabase(dbUrl);
    if (res.success) {
      verifiedSchemaCache.set(tenant.id, res.currentVersion);
      await updateTenant(tenant.id, {
        schemaVersion: res.currentVersion,
        migrationStatus: "synced",
        lastMigrationAt: new Date().toISOString(),
        lastMigrationError: null,
      });
      if (res.appliedVersions.length > 0) {
        await logControlActivity({
          tenantId: tenant.id,
          tenantName: tenant.name,
          action: "auto_migration",
          status: "ok",
          details: `Applied schema migration(s): ${res.appliedVersions.join(", ")}`,
        });
      }
    } else {
      await updateTenant(tenant.id, {
        migrationStatus: "error",
        lastMigrationError: res.error || "Unknown migration error",
      });
      await logControlActivity({
        tenantId: tenant.id,
        tenantName: tenant.name,
        action: "auto_migration",
        status: "error",
        details: res.error || "Migration failed",
      });
    }
    return res;
  })();

  migrationLocks.set(tenant.id, job);
  try {
    return await job;
  } finally {
    migrationLocks.delete(tenant.id);
  }
}

export async function sweepAllOutdatedTenants(force = false): Promise<{
  checked: number;
  updated: number;
  failed: number;
  results: Array<{ tenantId: string; tenantName: string; success: boolean; applied: string[]; error?: string }>;
}> {
  const tenants = await listTenants();
  const targets = tenants.filter(
    (t) =>
      t.status === "active" &&
      t.dbMode === "byo_postgres" &&
      Boolean(t.encryptedDatabaseUrl) &&
      (force || t.schemaVersion !== CURRENT_SCHEMA_VERSION || t.migrationStatus !== "synced")
  );

  let updated = 0;
  let failed = 0;
  const results: Array<{
    tenantId: string;
    tenantName: string;
    success: boolean;
    applied: string[];
    error?: string;
  }> = [];

  for (const t of targets) {
    const res = await ensureTenantSchemaUpToDate(t, force);
    if (res.success) updated++;
    else failed++;
    results.push({
      tenantId: t.id,
      tenantName: t.name,
      success: res.success,
      applied: res.appliedVersions,
      error: res.error,
    });
  }

  return {
    checked: targets.length,
    updated,
    failed,
    results,
  };
}

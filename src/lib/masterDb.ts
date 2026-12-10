import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { Pool } from "pg";
import bcrypt from "bcryptjs";
import { decryptSecret, encryptSecret, maskDatabaseUrl, maskKey } from "./cryptoVault";

export type TenantStatus = "active" | "suspended" | "pending_setup";
export type TenantDbMode = "managed" | "byo_postgres";
export type TenantStorageMode = "local" | "byo_s3";
export type TenantMigrationStatus = "synced" | "pending" | "error";

export interface TenantStorageConfig {
  provider?: string; // "r2" | "s3" | "spaces" | "b2" | "custom"
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
}

export interface ControlTenant {
  id: string;
  slug: string;
  name: string;
  ownerName: string;
  ownerUsername?: string;
  ownerEmail: string;
  status: TenantStatus;
  plan: string;
  dbMode: TenantDbMode;
  encryptedDatabaseUrl: string;
  dbHostMasked: string;
  schemaVersion: string | null;
  migrationStatus: TenantMigrationStatus;
  lastMigrationAt: string | null;
  lastMigrationError: string | null;
  storageMode: TenantStorageMode;
  encryptedStorageConfig: string;
  storageBucketMasked: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ControlActivityLog {
  id: string;
  tenantId: string | null;
  tenantName: string | null;
  action: string;
  status: "ok" | "warning" | "error";
  details: string;
  createdAt: string;
}

interface LocalMasterStore {
  adminEmail: string | null;
  adminPasswordHash: string | null;
  tenants: ControlTenant[];
  userDirectory: Array<{
    emailLower: string;
    usernameLower?: string;
    tenantId: string;
    updatedAt: string;
  }>;
  activityLogs: ControlActivityLog[];
}

const LOCAL_MASTER_FILE = path.join(process.cwd(), "prisma", "master-control.json");

const globalForMaster = globalThis as unknown as {
  __omniMasterPool?: Pool;
  __omniMasterInitialized?: Promise<void>;
  __omniLocalLock?: Promise<void>;
};

function usePostgresMaster(): boolean {
  const url = process.env.MASTER_DATABASE_URL || "";
  return url.startsWith("postgres://") || url.startsWith("postgresql://");
}

function getMasterPool(): Pool {
  if (!globalForMaster.__omniMasterPool) {
    const connStr = process.env.MASTER_DATABASE_URL!;
    globalForMaster.__omniMasterPool = new Pool({
      connectionString: connStr,
      max: 5,
      ssl: connStr.includes("localhost") || connStr.includes("127.0.0.1")
        ? undefined
        : { rejectUnauthorized: false },
    });
  }
  return globalForMaster.__omniMasterPool;
}

async function ensurePostgresMasterTables(): Promise<void> {
  if (!usePostgresMaster()) return;
  if (!globalForMaster.__omniMasterInitialized) {
    globalForMaster.__omniMasterInitialized = (async () => {
      const pool = getMasterPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS control_settings (
          id TEXT PRIMARY KEY,
          admin_email TEXT,
          admin_password_hash TEXT,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS control_tenants (
          id TEXT PRIMARY KEY,
          slug TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          owner_name TEXT NOT NULL DEFAULT '',
          owner_username TEXT NOT NULL DEFAULT '',
          owner_email TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active',
          plan TEXT NOT NULL DEFAULT 'byo_db',
          db_mode TEXT NOT NULL DEFAULT 'managed',
          encrypted_database_url TEXT NOT NULL DEFAULT '',
          db_host_masked TEXT NOT NULL DEFAULT '',
          schema_version TEXT,
          migration_status TEXT NOT NULL DEFAULT 'pending',
          last_migration_at TIMESTAMPTZ,
          last_migration_error TEXT,
          storage_mode TEXT NOT NULL DEFAULT 'local',
          encrypted_storage_config TEXT NOT NULL DEFAULT '',
          storage_bucket_masked TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE control_tenants ADD COLUMN IF NOT EXISTS owner_username TEXT NOT NULL DEFAULT '';
        CREATE TABLE IF NOT EXISTS control_user_directory (
          email_lower TEXT NOT NULL,
          username_lower TEXT NOT NULL DEFAULT '',
          tenant_id TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (email_lower, tenant_id)
        );
        ALTER TABLE control_user_directory ADD COLUMN IF NOT EXISTS username_lower TEXT NOT NULL DEFAULT '';
        CREATE TABLE IF NOT EXISTS control_activity_logs (
          id TEXT PRIMARY KEY,
          tenant_id TEXT,
          tenant_name TEXT,
          action TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ok',
          details TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    })().catch((err) => {
      globalForMaster.__omniMasterInitialized = undefined;
      throw err;
    });
  }
  await globalForMaster.__omniMasterInitialized;
}

async function readLocalMaster(): Promise<LocalMasterStore> {
  try {
    const raw = await fs.readFile(LOCAL_MASTER_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      adminEmail: parsed.adminEmail || null,
      adminPasswordHash: parsed.adminPasswordHash || null,
      tenants: Array.isArray(parsed.tenants) ? parsed.tenants : [],
      userDirectory: Array.isArray(parsed.userDirectory) ? parsed.userDirectory : [],
      activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
    };
  } catch {
    return {
      adminEmail: null,
      adminPasswordHash: null,
      tenants: [],
      userDirectory: [],
      activityLogs: [],
    };
  }
}

async function mutateLocalMaster<T>(fn: (store: LocalMasterStore) => Promise<T> | T): Promise<T> {
  const prev = globalForMaster.__omniLocalLock || Promise.resolve();
  let resolveNext!: () => void;
  globalForMaster.__omniLocalLock = new Promise<void>((r) => {
    resolveNext = r;
  });
  await prev;
  try {
    const store = await readLocalMaster();
    const res = await fn(store);
    await fs.mkdir(path.dirname(LOCAL_MASTER_FILE), { recursive: true });
    await fs.writeFile(LOCAL_MASTER_FILE, JSON.stringify(store, null, 2), "utf8");
    return res;
  } finally {
    resolveNext();
  }
}

function mapPgTenantRow(r: any): ControlTenant {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    ownerName: r.owner_name || "",
    ownerUsername: r.owner_username || "",
    ownerEmail: r.owner_email || "",
    status: (r.status as TenantStatus) || "active",
    plan: r.plan || "byo_db",
    dbMode: (r.db_mode as TenantDbMode) || "managed",
    encryptedDatabaseUrl: r.encrypted_database_url || "",
    dbHostMasked: r.db_host_masked || "",
    schemaVersion: r.schema_version || null,
    migrationStatus: (r.migration_status as TenantMigrationStatus) || "pending",
    lastMigrationAt: r.last_migration_at ? new Date(r.last_migration_at).toISOString() : null,
    lastMigrationError: r.last_migration_error || null,
    storageMode: (r.storage_mode as TenantStorageMode) || "local",
    encryptedStorageConfig: r.encrypted_storage_config || "",
    storageBucketMasked: r.storage_bucket_masked || "",
    notes: r.notes || "",
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function sanitizeSlug(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

// ---------- Super Admin Credentials (/control-panel-apq684) ----------

export async function getControlAdminState(): Promise<{
  isConfigured: boolean;
  adminEmail: string | null;
  source: "env" | "db" | "none";
}> {
  const envEmail = process.env.CONTROL_ADMIN_EMAIL?.trim().toLowerCase();
  const envPass = process.env.CONTROL_ADMIN_PASSWORD?.trim();
  if (envEmail && envPass) {
    return { isConfigured: true, adminEmail: envEmail, source: "env" };
  }

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      "SELECT admin_email, admin_password_hash FROM control_settings WHERE id = 'singleton'"
    );
    const row = rows[0];
    if (row?.admin_email && row?.admin_password_hash) {
      return { isConfigured: true, adminEmail: row.admin_email, source: "db" };
    }
    return { isConfigured: false, adminEmail: null, source: "none" };
  }

  const store = await readLocalMaster();
  if (store.adminEmail && store.adminPasswordHash) {
    return { isConfigured: true, adminEmail: store.adminEmail, source: "db" };
  }
  return { isConfigured: false, adminEmail: null, source: "none" };
}

export async function setupControlAdmin(email: string, password: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const hash = await bcrypt.hash(password, 10);

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    await getMasterPool().query(
      `INSERT INTO control_settings (id, admin_email, admin_password_hash, updated_at)
       VALUES ('singleton', $1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET admin_email = $1, admin_password_hash = $2, updated_at = NOW()`,
      [cleanEmail, hash]
    );
    return;
  }

  await mutateLocalMaster((store) => {
    store.adminEmail = cleanEmail;
    store.adminPasswordHash = hash;
  });
}

export async function verifyControlAdminCredentials(
  email: string,
  password: string
): Promise<{ ok: boolean; adminEmail?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const envEmail = process.env.CONTROL_ADMIN_EMAIL?.trim().toLowerCase();
  const envPass = process.env.CONTROL_ADMIN_PASSWORD?.trim();

  if (envEmail && envPass) {
    if (cleanEmail === envEmail && password === envPass) {
      return { ok: true, adminEmail: envEmail };
    }
    return { ok: false };
  }

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      "SELECT admin_email, admin_password_hash FROM control_settings WHERE id = 'singleton'"
    );
    const row = rows[0];
    if (!row?.admin_email || !row?.admin_password_hash) return { ok: false };
    if (cleanEmail !== row.admin_email.toLowerCase()) return { ok: false };
    const valid = await bcrypt.compare(password, row.admin_password_hash);
    return valid ? { ok: true, adminEmail: row.admin_email } : { ok: false };
  }

  const store = await readLocalMaster();
  if (!store.adminEmail || !store.adminPasswordHash) return { ok: false };
  if (cleanEmail !== store.adminEmail.toLowerCase()) return { ok: false };
  const valid = await bcrypt.compare(password, store.adminPasswordHash);
  return valid ? { ok: true, adminEmail: store.adminEmail } : { ok: false };
}

// ---------- Tenants CRUD ----------

export async function listTenants(): Promise<ControlTenant[]> {
  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      "SELECT * FROM control_tenants ORDER BY created_at DESC"
    );
    return rows.map(mapPgTenantRow);
  }
  const store = await readLocalMaster();
  return [...store.tenants].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getTenantById(id: string): Promise<ControlTenant | null> {
  if (!id) return null;
  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query("SELECT * FROM control_tenants WHERE id = $1", [id]);
    return rows[0] ? mapPgTenantRow(rows[0]) : null;
  }
  const store = await readLocalMaster();
  return store.tenants.find((t) => t.id === id) || null;
}

export async function getTenantBySlug(slug: string): Promise<ControlTenant | null> {
  const clean = sanitizeSlug(slug);
  if (!clean) return null;
  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      "SELECT * FROM control_tenants WHERE slug = $1",
      [clean]
    );
    return rows[0] ? mapPgTenantRow(rows[0]) : null;
  }
  const store = await readLocalMaster();
  return store.tenants.find((t) => t.slug === clean) || null;
}

export async function createTenant(input: {
  id?: string;
  slug: string;
  name: string;
  ownerName?: string;
  ownerUsername?: string;
  ownerEmail?: string;
  status?: TenantStatus;
  plan?: string;
  dbMode?: TenantDbMode;
  databaseUrl?: string;
  storageMode?: TenantStorageMode;
  storageConfig?: TenantStorageConfig;
  notes?: string;
}): Promise<ControlTenant> {
  const now = new Date().toISOString();
  const cleanSlug = sanitizeSlug(input.slug || input.name) || `agency-${Date.now().toString(36)}`;
  const id = input.id || `ten_${crypto.randomBytes(6).toString("hex")}`;
  const cleanDbUrl = (input.databaseUrl || "").trim();
  const dbMode: TenantDbMode = cleanDbUrl ? "byo_postgres" : input.dbMode || "managed";
  const storageMode: TenantStorageMode = input.storageConfig?.bucket
    ? "byo_s3"
    : input.storageMode || "local";

  const tenant: ControlTenant = {
    id,
    slug: cleanSlug,
    name: input.name.trim(),
    ownerName: (input.ownerName || "").trim(),
    ownerUsername: (input.ownerUsername || "").trim().toLowerCase(),
    ownerEmail: (input.ownerEmail || "").trim().toLowerCase(),
    status: input.status || "active",
    plan: input.plan || (dbMode === "byo_postgres" ? "byo_db" : "managed"),
    dbMode,
    encryptedDatabaseUrl: cleanDbUrl ? encryptSecret(cleanDbUrl) : "",
    dbHostMasked: cleanDbUrl ? maskDatabaseUrl(cleanDbUrl) : "",
    schemaVersion: null,
    migrationStatus: dbMode === "byo_postgres" ? "pending" : "synced",
    lastMigrationAt: null,
    lastMigrationError: null,
    storageMode,
    encryptedStorageConfig: input.storageConfig
      ? encryptSecret(JSON.stringify(input.storageConfig))
      : "",
    storageBucketMasked: input.storageConfig?.bucket
      ? `${input.storageConfig.provider || "s3"}://${input.storageConfig.bucket}`
      : "",
    notes: (input.notes || "").trim(),
    createdAt: now,
    updatedAt: now,
  };

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      `INSERT INTO control_tenants (
        id, slug, name, owner_name, owner_username, owner_email, status, plan, db_mode,
        encrypted_database_url, db_host_masked, schema_version, migration_status,
        last_migration_at, last_migration_error, storage_mode, encrypted_storage_config,
        storage_bucket_masked, notes, created_at, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
      ) RETURNING *`,
      [
        tenant.id,
        tenant.slug,
        tenant.name,
        tenant.ownerName,
        tenant.ownerUsername || "",
        tenant.ownerEmail,
        tenant.status,
        tenant.plan,
        tenant.dbMode,
        tenant.encryptedDatabaseUrl,
        tenant.dbHostMasked,
        tenant.schemaVersion,
        tenant.migrationStatus,
        tenant.lastMigrationAt,
        tenant.lastMigrationError,
        tenant.storageMode,
        tenant.encryptedStorageConfig,
        tenant.storageBucketMasked,
        tenant.notes,
        tenant.createdAt,
        tenant.updatedAt,
      ]
    );
    return mapPgTenantRow(rows[0]);
  }

  return mutateLocalMaster((store) => {
    if (store.tenants.some((t) => t.slug === tenant.slug)) {
      throw new Error("A workspace with this slug already exists.");
    }
    store.tenants.push(tenant);
    return tenant;
  });
}

export async function updateTenant(
  id: string,
  patch: Partial<{
    name: string;
    slug: string;
    ownerName: string;
    ownerUsername: string;
    ownerEmail: string;
    status: TenantStatus;
    plan: string;
    dbMode: TenantDbMode;
    rawDatabaseUrl: string;
    schemaVersion: string | null;
    migrationStatus: TenantMigrationStatus;
    lastMigrationAt: string | null;
    lastMigrationError: string | null;
    storageMode: TenantStorageMode;
    rawStorageConfig: TenantStorageConfig | null;
    notes: string;
  }>
): Promise<ControlTenant | null> {
  const existing = await getTenantById(id);
  if (!existing) return null;

  const updated: ControlTenant = {
    ...existing,
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.slug !== undefined ? { slug: sanitizeSlug(patch.slug) || existing.slug } : {}),
    ...(patch.ownerName !== undefined ? { ownerName: patch.ownerName.trim() } : {}),
    ...(patch.ownerUsername !== undefined ? { ownerUsername: patch.ownerUsername.trim().toLowerCase() } : {}),
    ...(patch.ownerEmail !== undefined ? { ownerEmail: patch.ownerEmail.trim().toLowerCase() } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.plan !== undefined ? { plan: patch.plan } : {}),
    ...(patch.dbMode !== undefined ? { dbMode: patch.dbMode } : {}),
    ...(patch.schemaVersion !== undefined ? { schemaVersion: patch.schemaVersion } : {}),
    ...(patch.migrationStatus !== undefined ? { migrationStatus: patch.migrationStatus } : {}),
    ...(patch.lastMigrationAt !== undefined ? { lastMigrationAt: patch.lastMigrationAt } : {}),
    ...(patch.lastMigrationError !== undefined ? { lastMigrationError: patch.lastMigrationError } : {}),
    ...(patch.storageMode !== undefined ? { storageMode: patch.storageMode } : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    updatedAt: new Date().toISOString(),
  };

  if (patch.rawDatabaseUrl !== undefined) {
    const cleanUrl = patch.rawDatabaseUrl.trim();
    if (cleanUrl) {
      updated.dbMode = "byo_postgres";
      updated.encryptedDatabaseUrl = encryptSecret(cleanUrl);
      updated.dbHostMasked = maskDatabaseUrl(cleanUrl);
    } else {
      updated.dbMode = "managed";
      updated.encryptedDatabaseUrl = "";
      updated.dbHostMasked = "";
    }
  }

  if (patch.rawStorageConfig !== undefined) {
    if (patch.rawStorageConfig && patch.rawStorageConfig.bucket) {
      updated.storageMode = "byo_s3";
      updated.encryptedStorageConfig = encryptSecret(JSON.stringify(patch.rawStorageConfig));
      updated.storageBucketMasked = `${patch.rawStorageConfig.provider || "s3"}://${patch.rawStorageConfig.bucket}`;
    } else {
      updated.storageMode = "local";
      updated.encryptedStorageConfig = "";
      updated.storageBucketMasked = "";
    }
  }

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      `UPDATE control_tenants SET
        slug=$2, name=$3, owner_name=$4, owner_username=$5, owner_email=$6, status=$7, plan=$8, db_mode=$9,
        encrypted_database_url=$10, db_host_masked=$11, schema_version=$12, migration_status=$13,
        last_migration_at=$14, last_migration_error=$15, storage_mode=$16,
        encrypted_storage_config=$17, storage_bucket_masked=$18, notes=$19, updated_at=$20
       WHERE id=$1 RETURNING *`,
      [
        updated.id,
        updated.slug,
        updated.name,
        updated.ownerName,
        updated.ownerUsername || "",
        updated.ownerEmail,
        updated.status,
        updated.plan,
        updated.dbMode,
        updated.encryptedDatabaseUrl,
        updated.dbHostMasked,
        updated.schemaVersion,
        updated.migrationStatus,
        updated.lastMigrationAt,
        updated.lastMigrationError,
        updated.storageMode,
        updated.encryptedStorageConfig,
        updated.storageBucketMasked,
        updated.notes,
        updated.updatedAt,
      ]
    );
    return rows[0] ? mapPgTenantRow(rows[0]) : null;
  }

  return mutateLocalMaster((store) => {
    const idx = store.tenants.findIndex((t) => t.id === id);
    if (idx < 0) return null;
    store.tenants[idx] = updated;
    return updated;
  });
}

export async function deleteTenant(id: string): Promise<boolean> {
  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const res = await getMasterPool().query("DELETE FROM control_tenants WHERE id = $1", [id]);
    await getMasterPool().query("DELETE FROM control_user_directory WHERE tenant_id = $1", [id]);
    return (res.rowCount || 0) > 0;
  }
  return mutateLocalMaster((store) => {
    const before = store.tenants.length;
    store.tenants = store.tenants.filter((t) => t.id !== id);
    store.userDirectory = store.userDirectory.filter((u) => u.tenantId !== id);
    return store.tenants.length < before;
  });
}

export function getDecryptedTenantDatabaseUrl(tenant: ControlTenant): string {
  return decryptSecret(tenant.encryptedDatabaseUrl);
}

export function getDecryptedTenantStorageConfig(
  tenant: ControlTenant
): TenantStorageConfig | null {
  if (tenant.storageMode !== "byo_s3" || !tenant.encryptedStorageConfig) return null;
  const raw = decryptSecret(tenant.encryptedStorageConfig);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.bucket && parsed.endpoint && parsed.accessKeyId && parsed.secretAccessKey) {
      return parsed as TenantStorageConfig;
    }
    return null;
  } catch {
    return null;
  }
}

export function getMaskedTenantStorageSummary(tenant: ControlTenant) {
  const cfg = getDecryptedTenantStorageConfig(tenant);
  if (!cfg) return null;
  return {
    provider: cfg.provider || "s3",
    endpoint: cfg.endpoint,
    region: cfg.region,
    bucket: cfg.bucket,
    accessKeyMasked: maskKey(cfg.accessKeyId),
    publicBaseUrl: cfg.publicBaseUrl || "",
  };
}

// ---------- User Email / Username -> Tenant Directory ----------

export function normalizeUsername(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "");
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  const clean = normalizeUsername(username);
  if (!clean || clean.length < 3) return false;

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      `SELECT 1 FROM control_user_directory WHERE username_lower = $1 OR email_lower = $1 LIMIT 1`,
      [clean]
    );
    if (rows.length > 0) return false;
    const ownerRes = await getMasterPool().query(
      `SELECT 1 FROM control_tenants WHERE LOWER(owner_username) = $1 LIMIT 1`,
      [clean]
    );
    return ownerRes.rows.length === 0;
  }

  const store = await readLocalMaster();
  const dirConflict = store.userDirectory.some(
    (u) => u.usernameLower === clean || u.emailLower === clean
  );
  if (dirConflict) return false;
  const tenantConflict = store.tenants.some(
    (t) => (t.ownerUsername || "").toLowerCase() === clean
  );
  return !tenantConflict;
}

function normalizeCompanyLookupText(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export async function findTenantByCompanyOrSlug(companyOrSlug: string): Promise<ControlTenant | null> {
  const raw = String(companyOrSlug || "").trim();
  if (!raw) return null;
  const bySlug = await getTenantBySlug(raw);
  if (bySlug) return bySlug;

  const lowerName = raw.toLowerCase().replace(/\s+/g, " ");
  const tenants = await listTenants();
  const exactName = tenants.find((t) => t.name.trim().toLowerCase().replace(/\s+/g, " ") === lowerName);
  if (exactName) return exactName;

  const normalizedQuery = normalizeCompanyLookupText(raw);
  if (normalizedQuery) {
    const normalizedMatches = tenants.filter(
      (t) => normalizeCompanyLookupText(t.name) === normalizedQuery || normalizeCompanyLookupText(t.slug) === normalizedQuery
    );
    if (normalizedMatches.length === 1) return normalizedMatches[0];
    const activeMatch = normalizedMatches.find((t) => t.status === "active");
    if (activeMatch) return activeMatch;
    if (normalizedMatches.length > 0) return normalizedMatches[0];
  }

  const handleQuery = normalizeUsername(raw.replace(/^@/, ""));
  if (handleQuery) {
    const ownerMatches = tenants.filter(
      (t) => (t.ownerUsername || "").toLowerCase() === handleQuery
    );
    if (ownerMatches.length === 1) return ownerMatches[0];
  }

  return null;
}

export async function unlinkUserFromTenant(
  tenantId: string,
  identifier?: { email?: string | null; username?: string | null }
): Promise<void> {
  const cleanEmail = String(identifier?.email || "").trim().toLowerCase();
  const cleanUsername = normalizeUsername(identifier?.username || "");
  if (!tenantId || (!cleanEmail && !cleanUsername)) return;

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    await getMasterPool().query(
      `DELETE FROM control_user_directory
       WHERE tenant_id = $1
         AND (
           ($2 <> '' AND email_lower = $2)
           OR ($3 <> '' AND username_lower = $3)
         )`,
      [tenantId, cleanEmail, cleanUsername]
    );
    return;
  }

  await mutateLocalMaster((store) => {
    store.userDirectory = store.userDirectory.filter(
      (u) =>
        !(
          u.tenantId === tenantId &&
          ((cleanEmail && u.emailLower === cleanEmail) ||
            (cleanUsername && u.usernameLower === cleanUsername))
        )
    );
  });
}

export async function linkUserEmailToTenant(
  emailOrIdentity: string,
  tenantId: string,
  username?: string
): Promise<void> {
  const cleanEmail = String(emailOrIdentity || "").trim().toLowerCase();
  const cleanUsername = normalizeUsername(username || "");
  const primaryKey = cleanEmail || cleanUsername;
  if (!primaryKey || !tenantId) return;

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    await getMasterPool().query(
      `INSERT INTO control_user_directory (email_lower, username_lower, tenant_id, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (email_lower, tenant_id) DO UPDATE SET
         username_lower = CASE WHEN EXCLUDED.username_lower <> '' THEN EXCLUDED.username_lower ELSE control_user_directory.username_lower END,
         updated_at = NOW()`,
      [primaryKey, cleanUsername, tenantId]
    );
    return;
  }

  await mutateLocalMaster((store) => {
    const idx = store.userDirectory.findIndex(
      (u) =>
        u.tenantId === tenantId &&
        ((cleanEmail && u.emailLower === cleanEmail) ||
          (cleanUsername && u.usernameLower === cleanUsername))
    );
    const existing = idx >= 0 ? store.userDirectory[idx] : undefined;
    const entry = {
      emailLower: cleanEmail || existing?.emailLower || cleanUsername,
      usernameLower: cleanUsername || existing?.usernameLower || "",
      tenantId,
      updatedAt: new Date().toISOString(),
    };
    if (idx >= 0) store.userDirectory[idx] = entry;
    else store.userDirectory.push(entry);
  });
}

export async function lookupTenantsForEmail(identifier: string): Promise<ControlTenant[]> {
  const cleanRaw = String(identifier || "").trim().toLowerCase();
  const cleanUser = normalizeUsername(cleanRaw);
  if (!cleanRaw && !cleanUser) return [];

  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      `SELECT t.* FROM control_tenants t
       INNER JOIN control_user_directory d ON d.tenant_id = t.id
       WHERE d.username_lower = $1 OR d.email_lower = $2
       ORDER BY d.updated_at DESC`,
      [cleanUser || cleanRaw, cleanRaw]
    );
    if (rows.length > 0) return rows.map(mapPgTenantRow);
    const ownerRes = await getMasterPool().query(
      "SELECT * FROM control_tenants WHERE LOWER(owner_username) = $1 OR LOWER(owner_email) = $2",
      [cleanUser || cleanRaw, cleanRaw]
    );
    return ownerRes.rows.map(mapPgTenantRow);
  }

  const store = await readLocalMaster();
  const matchedIds = store.userDirectory
    .filter(
      (u) =>
        (cleanUser && u.usernameLower === cleanUser) ||
        u.emailLower === cleanRaw
    )
    .map((u) => u.tenantId);
  const directOwnerIds = store.tenants
    .filter(
      (t) =>
        (cleanUser && (t.ownerUsername || "").toLowerCase() === cleanUser) ||
        t.ownerEmail.toLowerCase() === cleanRaw
    )
    .map((t) => t.id);
  const uniqueIds = Array.from(new Set([...matchedIds, ...directOwnerIds]));
  return store.tenants.filter((t) => uniqueIds.includes(t.id));
}

// ---------- Audit / Migration Logs ----------

export async function logControlActivity(entry: {
  tenantId?: string | null;
  tenantName?: string | null;
  action: string;
  status?: "ok" | "warning" | "error";
  details: string;
}): Promise<void> {
  const item: ControlActivityLog = {
    id: `clog_${crypto.randomBytes(6).toString("hex")}`,
    tenantId: entry.tenantId || null,
    tenantName: entry.tenantName || null,
    action: entry.action,
    status: entry.status || "ok",
    details: entry.details,
    createdAt: new Date().toISOString(),
  };

  try {
    if (usePostgresMaster()) {
      await ensurePostgresMasterTables();
      await getMasterPool().query(
        `INSERT INTO control_activity_logs (id, tenant_id, tenant_name, action, status, details, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          item.id,
          item.tenantId,
          item.tenantName,
          item.action,
          item.status,
          item.details,
          item.createdAt,
        ]
      );
      return;
    }

    await mutateLocalMaster((store) => {
      store.activityLogs.unshift(item);
      if (store.activityLogs.length > 200) {
        store.activityLogs = store.activityLogs.slice(0, 200);
      }
    });
  } catch (err) {
    console.error("[Control Activity Log Error]:", err);
  }
}

export async function listControlActivity(limit = 50): Promise<ControlActivityLog[]> {
  if (usePostgresMaster()) {
    await ensurePostgresMasterTables();
    const { rows } = await getMasterPool().query(
      "SELECT * FROM control_activity_logs ORDER BY created_at DESC LIMIT $1",
      [limit]
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id || null,
      tenantName: r.tenant_name || null,
      action: r.action,
      status: (r.status as "ok" | "warning" | "error") || "ok",
      details: r.details || "",
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  }
  const store = await readLocalMaster();
  return store.activityLogs.slice(0, limit);
}

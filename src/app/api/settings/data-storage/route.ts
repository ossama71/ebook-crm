import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import {
  getMaskedTenantStorageSummary,
  getTenantById,
  logControlActivity,
  updateTenant,
} from "@/lib/masterDb";
import { disconnectTenantClient, getPrismaForTenant } from "@/lib/tenantDb";
import {
  CURRENT_SCHEMA_VERSION,
  ensureTenantSchemaUpToDate,
  migratePostgresDatabase,
  testPostgresConnection,
} from "@/lib/schemaMigrator";
import { testS3BucketConnection } from "@/lib/objectStorage";
import { prisma } from "@/lib/prisma";
import { runWithTenantStore } from "@/lib/tenantContext";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can access data and storage infrastructure settings." },
        { status: 403 }
      );
    }

    const tenantId = sessionUser.tenantId || "omni-tenant-01";
    const tenant = await getTenantById(tenantId);
    const storageSummary = tenant ? getMaskedTenantStorageSummary(tenant) : null;

    return NextResponse.json({
      success: true,
      workspace: tenant
        ? {
            id: tenant.id,
            slug: tenant.slug,
            name: tenant.name,
            status: tenant.status,
            dbMode: tenant.dbMode,
            maskedDatabaseUrl: tenant.dbHostMasked || null,
            hasCustomDatabase: tenant.dbMode === "byo_postgres" && Boolean(tenant.encryptedDatabaseUrl),
            schemaVersion: tenant.schemaVersion || null,
            currentSchemaVersion: CURRENT_SCHEMA_VERSION,
            migrationStatus: tenant.migrationStatus || "pending",
            lastMigrationAt: tenant.lastMigrationAt,
            lastMigrationError: tenant.lastMigrationError,
            storage: storageSummary,
          }
        : null,
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/data-storage GET", "Failed to load database & storage settings");
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can modify database & storage credentials." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { action } = body;
    const tenantId = sessionUser.tenantId || "omni-tenant-01";
    const tenant = await getTenantById(tenantId);

    if (!tenant) {
      return NextResponse.json({ success: false, error: "Workspace record not found." }, { status: 404 });
    }

    if (action === "test_db") {
      const databaseUrl = typeof body.databaseUrl === "string" ? body.databaseUrl.trim() : "";
      if (!databaseUrl) {
        return NextResponse.json({ success: false, error: "Please enter a PostgreSQL connection URL." }, { status: 400 });
      }
      const probe = await testPostgresConnection(databaseUrl);
      if (!probe.success) {
        return NextResponse.json(
          { success: false, error: probe.error || "Unable to connect to PostgreSQL server." },
          { status: 400 }
        );
      }
      return NextResponse.json({
        success: true,
        message: "Connection verified! SSL handshake and PostgreSQL authentication succeeded.",
        serverVersion: probe.version,
      });
    }

    if (action === "save_db") {
      const databaseUrl = typeof body.databaseUrl === "string" ? body.databaseUrl.trim() : "";
      if (!databaseUrl) {
        return NextResponse.json({ success: false, error: "Please enter a valid PostgreSQL connection URL." }, { status: 400 });
      }

      const probe = await testPostgresConnection(databaseUrl);
      if (!probe.success) {
        return NextResponse.json(
          { success: false, error: probe.error || "Connection test failed. Credentials were not saved." },
          { status: 400 }
        );
      }

      const mig = await migratePostgresDatabase(databaseUrl);
      if (!mig.success) {
        return NextResponse.json(
          { success: false, error: mig.error || "Connected, but schema table provisioning failed." },
          { status: 400 }
        );
      }

      // Snapshot current workspace users, brands & core settings before switching to BYO Postgres
      const [
        existingUsers,
        existingBrands,
        existingBrandConfigs,
        existingBrandEmailAccounts,
        existingBrandMailboxes,
        existingChatSettings,
        existingEmailSettings,
        existingAiSettings,
      ] = await Promise.all([
        prisma.user.findMany().catch(() => []),
        prisma.brand.findMany().catch(() => []),
        prisma.brandChatConfig.findMany().catch(() => []),
        prisma.brandEmailAccount.findMany().catch(() => []),
        prisma.brandMailbox.findMany().catch(() => []),
        prisma.chatSettings.findUnique({ where: { id: "global-chat-settings" } }).catch(() => null),
        prisma.emailSettings.findUnique({ where: { id: "global-email-settings" } }).catch(() => null),
        prisma.aiSettings.findUnique({ where: { id: "global-ai-settings" } }).catch(() => null),
      ]);

      const previousDbMode = tenant.dbMode;
      const previousDbUrl = tenant.encryptedDatabaseUrl;

      await disconnectTenantClient(tenantId);
      const updated = await updateTenant(tenantId, {
        dbMode: "byo_postgres",
        rawDatabaseUrl: databaseUrl,
        schemaVersion: mig.currentVersion,
        migrationStatus: "synced",
        lastMigrationAt: new Date().toISOString(),
        lastMigrationError: null,
      });

      // Migrate owner + staff + brands + settings into the fresh BYO DB (fail loudly & roll back if owner sync fails)
      try {
        const targetClient = await getPrismaForTenant(tenantId);
        await runWithTenantStore({ tenantId, prismaClient: targetClient }, async () => {
          const ownerRecord = existingUsers.find((u) => u.id === sessionUser.id);
          if (ownerRecord) {
            const existsInNewDb = await targetClient.user.findUnique({
              where: { id: ownerRecord.id },
            });
            if (!existsInNewDb) {
              await targetClient.user.create({ data: ownerRecord as any });
            }
          }

          for (const b of existingBrands) {
            const exists = await targetClient.brand.findUnique({ where: { id: b.id } }).catch(() => null);
            if (!exists) {
              await targetClient.brand.create({ data: b as any }).catch(() => {});
            }
          }
          for (const cfg of existingBrandConfigs) {
            const exists = await targetClient.brandChatConfig.findUnique({ where: { id: cfg.id } }).catch(() => null);
            if (!exists) {
              await targetClient.brandChatConfig.create({ data: cfg as any }).catch(() => {});
            }
          }
          for (const acc of existingBrandEmailAccounts) {
            const exists = await targetClient.brandEmailAccount.findUnique({ where: { id: acc.id } }).catch(() => null);
            if (!exists) {
              await targetClient.brandEmailAccount.create({ data: acc as any }).catch(() => {});
            }
          }
          for (const mb of existingBrandMailboxes) {
            const exists = await targetClient.brandMailbox.findUnique({ where: { id: mb.id } }).catch(() => null);
            if (!exists) {
              await targetClient.brandMailbox.create({ data: mb as any }).catch(() => {});
            }
          }
          for (const u of existingUsers) {
            if (u.id === sessionUser.id) continue;
            const exists = await targetClient.user.findUnique({ where: { id: u.id } }).catch(() => null);
            if (!exists) {
              await targetClient.user.create({ data: u as any }).catch(() => {});
            }
          }
          if (existingChatSettings) {
            const exists = await targetClient.chatSettings.findUnique({ where: { id: "global-chat-settings" } }).catch(() => null);
            if (!exists) await targetClient.chatSettings.create({ data: existingChatSettings as any }).catch(() => {});
          }
          if (existingEmailSettings) {
            const exists = await targetClient.emailSettings.findUnique({ where: { id: "global-email-settings" } }).catch(() => null);
            if (!exists) await targetClient.emailSettings.create({ data: existingEmailSettings as any }).catch(() => {});
          }
          if (existingAiSettings) {
            const exists = await targetClient.aiSettings.findUnique({ where: { id: "global-ai-settings" } }).catch(() => null);
            if (!exists) await targetClient.aiSettings.create({ data: existingAiSettings as any }).catch(() => {});
          }
        });
      } catch (syncErr) {
        await disconnectTenantClient(tenantId);
        await updateTenant(tenantId, {
          dbMode: previousDbMode,
          encryptedDatabaseUrl: previousDbUrl,
        } as any).catch(() => {});
        return NextResponse.json(
          {
            success: false,
            error: "Connected to database, but copying your owner account failed. Reverted to previous DB so you are not locked out.",
          },
          { status: 500 }
        );
      }

      await logControlActivity({
        tenantId,
        tenantName: tenant.name,
        action: "tenant.byo_db_configured",
        details: `Connected external PostgreSQL (${mig.currentVersion}) for ${tenant.name}`,
        status: "ok",
      });

      return NextResponse.json({
        success: true,
        message: `Connected your external PostgreSQL database and applied schema ${mig.currentVersion}.`,
        schemaVersion: updated?.schemaVersion || mig.currentVersion,
      });
    }

    if (action === "sync_schema") {
      if (tenant.dbMode !== "byo_postgres" || !tenant.encryptedDatabaseUrl) {
        return NextResponse.json(
          { success: false, error: "Workspace is using managed platform storage; no external sync required." },
          { status: 400 }
        );
      }

      const res = await ensureTenantSchemaUpToDate(tenant, true);
      if (!res.success) {
        return NextResponse.json(
          { success: false, error: res.error || "Schema sync failed." },
          { status: 400 }
        );
      }
      return NextResponse.json({
        success: true,
        message: `Schema synced to ${res.currentVersion}.`,
        schemaVersion: res.currentVersion,
      });
    }

    if (action === "test_storage" || action === "save_storage") {
      const storageConfig = {
        provider: String(body.provider || "cloudflare_r2"),
        bucket: String(body.bucket || "").trim(),
        region: String(body.region || "auto").trim() || "auto",
        endpoint: String(body.endpoint || "").trim(),
        accessKeyId: String(body.accessKeyId || "").trim(),
        secretAccessKey: String(body.secretAccessKey || "").trim(),
        publicBaseUrl: typeof body.publicBaseUrl === "string" ? body.publicBaseUrl.trim() : "",
      };

      if (!storageConfig.bucket || !storageConfig.endpoint || !storageConfig.accessKeyId || !storageConfig.secretAccessKey) {
        return NextResponse.json(
          { success: false, error: "Bucket name, S3 endpoint URL, Access Key ID, and Secret Access Key are required." },
          { status: 400 }
        );
      }

      const probe = await testS3BucketConnection(storageConfig);
      if (!probe.success) {
        return NextResponse.json(
          { success: false, error: probe.error || "Bucket verification failed." },
          { status: 400 }
        );
      }

      if (action === "test_storage") {
        return NextResponse.json({
          success: true,
          message: `Verified write access to bucket "${storageConfig.bucket}".`,
        });
      }

      await updateTenant(tenantId, { rawStorageConfig: storageConfig });
      await logControlActivity({
        tenantId,
        tenantName: tenant.name,
        action: "tenant.byo_storage_configured",
        details: `Connected BYO ${storageConfig.provider} bucket "${storageConfig.bucket}"`,
        status: "ok",
      });

      return NextResponse.json({
        success: true,
        message: `Saved encrypted ${storageConfig.provider} credentials for bucket "${storageConfig.bucket}".`,
      });
    }

    if (action === "clear_storage") {
      await updateTenant(tenantId, { rawStorageConfig: null });
      return NextResponse.json({
        success: true,
        message: "Removed custom S3 storage configuration; reverted to default local storage.",
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported data-storage action." }, { status: 400 });
  } catch (error) {
    return apiErrorResponse(error, "API settings/data-storage POST", "Failed to save database or storage settings");
  }
}

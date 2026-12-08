import { NextRequest, NextResponse } from "next/server";
import { hashPassword, isControlAdminAuthenticated } from "@/lib/auth";
import {
  createTenant,
  deleteTenant,
  getMaskedTenantStorageSummary,
  getTenantBySlug,
  linkUserEmailToTenant,
  listControlActivity,
  listTenants,
  logControlActivity,
  sanitizeSlug,
  updateTenant,
} from "@/lib/masterDb";
import {
  CURRENT_SCHEMA_VERSION,
  migratePostgresDatabase,
  testPostgresConnection,
} from "@/lib/schemaMigrator";
import { getDefaultPrismaClient, getPrismaForTenant } from "@/lib/tenantDb";
import { runWithTenantStore } from "@/lib/tenantContext";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const auth = await isControlAdminAuthenticated();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const [tenants, activityLogs] = await Promise.all([listTenants(), listControlActivity(50)]);

    const sanitizedTenants = tenants.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      ownerName: t.ownerName,
      ownerUsername: t.ownerUsername || "",
      ownerEmail: t.ownerEmail,
      status: t.status,
      plan: t.plan,
      notes: t.notes,
      dbMode: t.dbMode,
      dbHostMasked: t.dbHostMasked,
      hasCustomDatabase: t.dbMode === "byo_postgres" && Boolean(t.encryptedDatabaseUrl),
      schemaVersion: t.schemaVersion,
      migrationStatus: t.migrationStatus,
      lastMigrationAt: t.lastMigrationAt,
      lastMigrationError: t.lastMigrationError,
      storage: getMaskedTenantStorageSummary(t),
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));

    return NextResponse.json({
      success: true,
      currentSchemaVersion: CURRENT_SCHEMA_VERSION,
      tenants: sanitizedTenants,
      activityLogs,
    });
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/tenants GET", "Failed to load tenant workspaces");
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await isControlAdminAuthenticated();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      name,
      slug: rawSlug,
      ownerName,
      ownerUsername,
      ownerEmail,
      ownerPassword,
      plan = "pro",
      notes = "",
      databaseUrl,
    } = body;

    if (!name || !ownerEmail || !ownerPassword) {
      return NextResponse.json(
        { success: false, error: "Agency name, owner email, and initial password are required." },
        { status: 400 }
      );
    }

    const slug = sanitizeSlug(rawSlug || name);
    if (!slug) {
      return NextResponse.json({ success: false, error: "Invalid workspace slug." }, { status: 400 });
    }

    const existing = await getTenantBySlug(slug);
    if (existing) {
      return NextResponse.json(
        { success: false, error: `Workspace slug "${slug}" already exists.` },
        { status: 409 }
      );
    }

    const cleanDbUrl = typeof databaseUrl === "string" ? databaseUrl.trim() : "";
    let schemaVer: string = CURRENT_SCHEMA_VERSION;
    if (cleanDbUrl) {
      const probe = await testPostgresConnection(cleanDbUrl);
      if (!probe.success) {
        return NextResponse.json(
          { success: false, error: probe.error || "Unable to connect to external PostgreSQL URL." },
          { status: 400 }
        );
      }
      const mig = await migratePostgresDatabase(cleanDbUrl);
      if (!mig.success) {
        return NextResponse.json(
          { success: false, error: mig.error || "Connected, but Postgres schema migration failed." },
          { status: 400 }
        );
      }
      schemaVer = mig.currentVersion;
    }

    const cleanEmail = String(ownerEmail).trim().toLowerCase();
    const cleanUsername = String(ownerUsername || cleanEmail.split("@")[0] || slug)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, "");
    const cleanOwnerName = String(ownerName || name).trim();
    const tenant = await createTenant({
      slug,
      name: String(name).trim(),
      ownerName: cleanOwnerName,
      ownerUsername: cleanUsername,
      ownerEmail: cleanEmail,
      plan: String(plan || "pro"),
      notes: String(notes || ""),
      dbMode: cleanDbUrl ? "byo_postgres" : "managed",
      databaseUrl: cleanDbUrl || undefined,
      status: "active",
    });

    if (cleanDbUrl) {
      await updateTenant(tenant.id, {
        schemaVersion: schemaVer,
        migrationStatus: "synced",
        lastMigrationAt: new Date().toISOString(),
        lastMigrationError: null,
      });
    }

    try {
      const client = cleanDbUrl ? await getPrismaForTenant(tenant.id) : getDefaultPrismaClient();
      const pwHash = await hashPassword(String(ownerPassword));
      await runWithTenantStore({ tenantId: tenant.id, prismaClient: client }, async () => {
        await client.user.upsert({
          where: { loginEmail: cleanEmail },
          update: {
            realFullName: cleanOwnerName,
            username: cleanUsername,
            passwordHash: pwHash,
            role: "owner",
            approvalStatus: "approved",
            isActive: true,
            canReassignLeads: true,
            canDeleteLeads: true,
            canChat: true,
          },
          create: {
            tenantId: tenant.id,
            realFullName: cleanOwnerName,
            username: cleanUsername,
            loginEmail: cleanEmail,
            passwordHash: pwHash,
            role: "owner",
            approvalStatus: "approved",
            isActive: true,
            canReassignLeads: true,
            canDeleteLeads: true,
            canChat: true,
            maxConcurrentChats: 10,
          },
        });
      });

      await linkUserEmailToTenant(cleanEmail, tenant.id, cleanUsername);
    } catch (seedErr) {
      await deleteTenant(tenant.id);
      throw seedErr;
    }

    await logControlActivity({
      tenantId: tenant.id,
      tenantName: tenant.name,
      action: "tenant.created",
      details: `Provisioned "${tenant.name}" (${tenant.slug}) [${tenant.dbMode}]`,
      status: "ok",
    });

    return NextResponse.json({ success: true, tenant }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/tenants POST", "Failed to provision tenant workspace");
  }
}

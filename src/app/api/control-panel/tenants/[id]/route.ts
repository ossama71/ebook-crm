import { NextRequest, NextResponse } from "next/server";
import { isControlAdminAuthenticated } from "@/lib/auth";
import {
  deleteTenant,
  getTenantById,
  logControlActivity,
  updateTenant,
} from "@/lib/masterDb";
import { disconnectTenantClient } from "@/lib/tenantDb";
import {
  dropManagedTenantSchema,
  migratePostgresDatabase,
  testPostgresConnection,
} from "@/lib/schemaMigrator";
import { apiErrorResponse } from "@/lib/apiError";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await isControlAdminAuthenticated();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const existing = await getTenantById(id);
    if (!existing) {
      return NextResponse.json({ success: false, error: "Tenant workspace not found." }, { status: 404 });
    }

    const body = await req.json();
    const patch: Record<string, any> = {};

    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
    if (typeof body.plan === "string" && body.plan.trim()) patch.plan = body.plan.trim();
    if (typeof body.notes === "string") patch.notes = body.notes;
    if (body.status === "active" || body.status === "suspended" || body.status === "pending_setup") {
      patch.status = body.status;
    }

    if (typeof body.databaseUrl === "string" && body.databaseUrl.trim()) {
      const url = body.databaseUrl.trim();
      const probe = await testPostgresConnection(url);
      if (!probe.success) {
        return NextResponse.json(
          { success: false, error: probe.error || "Unable to connect to provided PostgreSQL URL." },
          { status: 400 }
        );
      }
      const mig = await migratePostgresDatabase(url);
      if (!mig.success) {
        return NextResponse.json(
          { success: false, error: mig.error || "PostgreSQL schema migration failed." },
          { status: 400 }
        );
      }
      patch.dbMode = "byo_postgres";
      patch.rawDatabaseUrl = url;
      patch.schemaVersion = mig.currentVersion;
      patch.migrationStatus = "synced";
      patch.lastMigrationAt = new Date().toISOString();
      patch.lastMigrationError = null;
      await disconnectTenantClient(id);
    }

    if (patch.status === "suspended") {
      await disconnectTenantClient(id);
    }

    const updated = await updateTenant(id, patch);

    await logControlActivity({
      tenantId: id,
      tenantName: existing.name,
      action: patch.status ? `tenant.status_${patch.status}` : "tenant.updated",
      details: patch.status
        ? `Workspace "${existing.name}" status changed to ${patch.status}`
        : `Updated settings for "${existing.name}"`,
      status: patch.status === "suspended" ? "warning" : "ok",
    });

    return NextResponse.json({ success: true, tenant: updated });
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/tenants/[id] PATCH", "Failed to update tenant workspace");
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await isControlAdminAuthenticated();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (id === "omni-tenant-01") {
      return NextResponse.json(
        { success: false, error: "Cannot delete the primary platform root workspace." },
        { status: 400 }
      );
    }

    const existing = await getTenantById(id);
    if (!existing) {
      return NextResponse.json({ success: false, error: "Tenant not found." }, { status: 404 });
    }

    await disconnectTenantClient(id);
    if (existing.dbMode === "managed" && process.env.DATABASE_URL) {
      await dropManagedTenantSchema(process.env.DATABASE_URL, id);
    }
    await deleteTenant(id);
    await logControlActivity({
      tenantId: id,
      tenantName: existing.name,
      action: "tenant.deleted",
      details: `Removed tenant workspace "${existing.name}" (${existing.slug}) from control plane`,
      status: "ok",
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/tenants/[id] DELETE", "Failed to delete tenant");
  }
}

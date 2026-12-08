import { NextRequest, NextResponse } from "next/server";
import { isControlAdminAuthenticated } from "@/lib/auth";
import { getTenantById, logControlActivity } from "@/lib/masterDb";
import { ensureTenantSchemaUpToDate, sweepAllOutdatedTenants } from "@/lib/schemaMigrator";
import { apiErrorResponse } from "@/lib/apiError";

export async function POST(req: NextRequest) {
  try {
    const auth = await isControlAdminAuthenticated();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";
    const force = Boolean(body.force);

    if (tenantId) {
      const tenant = await getTenantById(tenantId);
      if (!tenant) {
        return NextResponse.json({ success: false, error: "Tenant workspace not found." }, { status: 404 });
      }
      if (tenant.dbMode !== "byo_postgres" || !tenant.encryptedDatabaseUrl) {
        return NextResponse.json(
          { success: false, error: "This workspace uses the managed platform DB (no external migration required)." },
          { status: 400 }
        );
      }

      const result = await ensureTenantSchemaUpToDate(tenant, true);
      await logControlActivity({
        tenantId: tenant.id,
        tenantName: tenant.name,
        action: "migration.single",
        details: result.success
          ? `Migrated "${tenant.name}" to schema ${result.currentVersion}`
          : `Migration failed for "${tenant.name}": ${result.error || "Unknown error"}`,
        status: result.success ? "ok" : "error",
      });

      return NextResponse.json(
        {
          success: result.success,
          result,
          error: result.error,
        },
        { status: result.success ? 200 : 400 }
      );
    }

    const sweep = await sweepAllOutdatedTenants(force);
    await logControlActivity({
      action: "migration.sweep_manual",
      details: `Swept ${sweep.checked} external DB(s): ${sweep.updated} updated, ${sweep.failed} failed`,
      status: sweep.failed > 0 ? "error" : "ok",
    });

    return NextResponse.json({
      success: true,
      ...sweep,
    });
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/migrations POST", "Schema migration sweep failed");
  }
}

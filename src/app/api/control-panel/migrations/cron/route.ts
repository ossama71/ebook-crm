import { NextRequest, NextResponse } from "next/server";
import { isControlAdminAuthenticated } from "@/lib/auth";
import { sweepAllOutdatedTenants } from "@/lib/schemaMigrator";
import { apiErrorResponse } from "@/lib/apiError";

const INTERNAL_CRON_SECRET = process.env.JWT_SECRET || "omnipublish-internal-cron";

export async function POST(req: NextRequest) {
  try {
    const headerSecret = req.headers.get("x-internal-cron-secret");
    const isInternalCron = Boolean(headerSecret && headerSecret === INTERNAL_CRON_SECRET);
    const auth = isInternalCron ? { ok: true } : await isControlAdminAuthenticated();

    if (!auth.ok) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const sweep = await sweepAllOutdatedTenants(false);
    return NextResponse.json({
      success: true,
      trigger: isInternalCron ? "internal_cron" : "manual",
      ...sweep,
    });
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/migrations/cron POST", "Cron schema migration failed");
  }
}

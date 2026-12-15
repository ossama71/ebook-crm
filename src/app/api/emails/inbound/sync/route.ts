import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { listActiveTenantIds, withResolvedTenant } from "@/lib/tenantRequest";
import { syncAllConnectedMailboxes } from "@/lib/imapSync";

const INTERNAL_CRON_SECRET =
  process.env.INTERNAL_CRON_SECRET ||
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV !== "production" ? "omnipublish-internal-cron" : "");

export async function GET(request: NextRequest) {
  try {
    const cronHeader = request.headers.get("x-internal-cron-secret") || "";
    const isInternalCron = Boolean(INTERNAL_CRON_SECRET && cronHeader === INTERNAL_CRON_SECRET);

    if (isInternalCron) {
      const force = request.nextUrl.searchParams.get("force") === "1";
      const tenantIds = await listActiveTenantIds();
      let mailboxesChecked = 0;
      let imported = 0;
      let skipped = 0;

      for (const tenantId of tenantIds) {
        try {
          const summary = await withResolvedTenant(tenantId, () =>
            syncAllConnectedMailboxes({ force, minIntervalMs: 12000 })
          );
          mailboxesChecked += summary.mailboxesChecked;
          imported += summary.imported;
          skipped += summary.skipped;
          if (summary.errors.length > 0) {
            console.warn(`[ImapSync] Tenant ${tenantId} errors:`, summary.errors);
          }
        } catch (err: any) {
          console.warn(`[ImapSync] Tenant ${tenantId} failed:`, err?.message || err);
        }
      }

      return NextResponse.json({
        success: true,
        mailboxesChecked,
        imported,
        skipped,
      });
    }

    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const force = request.nextUrl.searchParams.get("force") === "1";
    const summary = await withResolvedTenant(sessionUser.tenantId || "omni-tenant-01", () =>
      syncAllConnectedMailboxes({ force, minIntervalMs: 5000 })
    );

    return NextResponse.json(summary);
  } catch (error) {
    return apiErrorResponse(error, "API emails/inbound/sync/route.ts", "Inbound IMAP sync failed");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const summary = await withResolvedTenant(sessionUser.tenantId || "omni-tenant-01", () =>
      syncAllConnectedMailboxes({ force: body?.force !== false, minIntervalMs: 4000 })
    );

    return NextResponse.json(summary);
  } catch (error) {
    return apiErrorResponse(error, "API emails/inbound/sync/route.ts", "Inbound IMAP sync failed");
  }
}

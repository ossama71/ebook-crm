import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { verifyTrackingSignature } from "@/lib/trackingSignature";

export async function GET(request: NextRequest) {
  const cid = request.nextUrl.searchParams.get("cid");
  const lid = request.nextUrl.searchParams.get("lid");
  const logId = request.nextUrl.searchParams.get("log");
  const rawUrl = request.nextUrl.searchParams.get("url") || "/";
  const tenantParam = request.nextUrl.searchParams.get("tenant") || "";
  const sig = request.nextUrl.searchParams.get("sig");

  const sigValid =
    verifyTrackingSignature(["click", cid, lid, logId, rawUrl, tenantParam], sig) ||
    (!tenantParam && verifyTrackingSignature(["click", cid, lid, logId, rawUrl], sig));

  let redirectTarget: URL = new URL("/", request.url);
  if (sigValid) {
    const decoded = rawUrl.replace(/&amp;/g, "&");
    const isSafeRelative = decoded.startsWith("/") && !decoded.startsWith("//");
    if (/^https?:\/\//i.test(decoded)) {
      try {
        redirectTarget = new URL(decoded);
      } catch {}
    } else if (isSafeRelative) {
      redirectTarget = new URL(decoded, request.url);
    }
  }

  if (cid && lid && logId && sigValid) {
    try {
      await withResolvedTenant(request, async () => {
        const log = await prisma.campaignExecutionLog.findUnique({ where: { id: logId } });
        if (log && log.campaignId === cid && log.leadId === lid && !log.clickedAt) {
          await prisma.campaignExecutionLog.update({
            where: { id: log.id },
            data: {
              clickedAt: new Date(),
              outcome: log.outcome?.includes("Link Clicked")
                ? log.outcome
                : `${log.outcome || "Delivered"} • Link Clicked`,
            },
          });
          await prisma.leadLifecycleEvent.create({
            data: {
              leadId: lid,
              eventType: "link_clicked",
              channel: "Campaign Link",
              title: "Prospect Clicked Campaign CTA Link",
              details: `Destination: ${redirectTarget.toString()}`,
              outcome: "Link Clicked",
              actorName: "System Tracker",
              occurredAt: new Date(),
            },
          });
        }
      });
    } catch {
      // ignore tracking errors
    }
  }

  return NextResponse.redirect(redirectTarget, 302);
}

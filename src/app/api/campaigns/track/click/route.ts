import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";

export async function GET(request: NextRequest) {
  const cid = request.nextUrl.searchParams.get("cid");
  const lid = request.nextUrl.searchParams.get("lid");
  const logId = request.nextUrl.searchParams.get("log");
  const rawUrl = request.nextUrl.searchParams.get("url") || "/";

  let redirectTarget = rawUrl;
  const isSafeRelative = redirectTarget.startsWith("/") && !redirectTarget.startsWith("//");
  if (!/^https?:\/\//i.test(redirectTarget) && !isSafeRelative) {
    redirectTarget = "/";
  }

  if (cid && lid) {
    try {
      await withResolvedTenant(request, async () => {
        if (logId) {
          const log = await prisma.campaignExecutionLog.findUnique({ where: { id: logId } });
          if (log && !log.clickedAt) {
            await prisma.campaignExecutionLog.update({
              where: { id: log.id },
              data: { clickedAt: new Date(), status: "replied", outcome: `${log.outcome || "Sent"} • Link Clicked` },
            });
            await prisma.outreachCampaign.update({
              where: { id: cid },
              data: { repliedOrPositiveCount: { increment: 1 } },
            });
          }
        } else {
          await prisma.outreachCampaign.update({
            where: { id: cid },
            data: { repliedOrPositiveCount: { increment: 1 } },
          });
        }

        await prisma.leadLifecycleEvent.create({
          data: {
            leadId: lid,
            eventType: "link_clicked",
            channel: "Campaign Link",
            title: "Prospect Clicked Campaign CTA Link",
            details: `Destination: ${redirectTarget}`,
            outcome: "Link Clicked",
            actorName: "System Tracker",
            occurredAt: new Date(),
          },
        });
      });
    } catch {
      // ignore tracking errors
    }
  }

  return NextResponse.redirect(redirectTarget, 302);
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { verifyTrackingSignature } from "@/lib/trackingSignature";

// 1x1 transparent GIF bytes
const PIXEL_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

export async function GET(request: NextRequest) {
  const cid = request.nextUrl.searchParams.get("cid");
  const lid = request.nextUrl.searchParams.get("lid");
  const logId = request.nextUrl.searchParams.get("log");
  const mid = request.nextUrl.searchParams.get("mid");
  const tenantParam = request.nextUrl.searchParams.get("tenant") || "";
  const sig = request.nextUrl.searchParams.get("sig");

  const sigValid =
    verifyTrackingSignature(["open", cid, lid, logId, mid, tenantParam], sig) ||
    (!tenantParam && verifyTrackingSignature(["open", cid, lid, logId], sig));

  if (logId && cid && lid && sigValid) {
    try {
      await withResolvedTenant(request, async () => {
        const log = await prisma.campaignExecutionLog.findUnique({ where: { id: logId } });
        if (log && log.campaignId === cid && log.leadId === lid) {
          if (!log.openedAt) {
            await prisma.campaignExecutionLog.update({
              where: { id: log.id },
              data: { openedAt: new Date() },
            });
            await prisma.leadLifecycleEvent.create({
              data: {
                leadId: lid,
                eventType: "email_opened",
                channel: "Email",
                title: "Email Opened by Prospect",
                outcome: "Open Pixel Triggered",
                actorName: "System Tracker",
                occurredAt: new Date(),
              },
            });
          }
          if (mid) {
            await prisma.emailMessage
              .updateMany({
                where: {
                  id: mid,
                  senderType: "closer",
                  status: { in: ["delivered", "opened"] },
                },
                data: {
                  status: "opened",
                  openCount: { increment: 1 },
                  lastOpenedAt: new Date(),
                },
              })
              .catch(() => {});
            await prisma.emailMessage
              .updateMany({
                where: {
                  id: mid,
                  senderType: "closer",
                  status: "clicked",
                },
                data: {
                  openCount: { increment: 1 },
                  lastOpenedAt: new Date(),
                },
              })
              .catch(() => {});
          }
        }
      });
    } catch {
      // Never break image response
    }
  }

  return new NextResponse(PIXEL_GIF, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    },
  });
}

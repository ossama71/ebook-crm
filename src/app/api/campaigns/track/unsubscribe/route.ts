import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { verifyTrackingSignature } from "@/lib/trackingSignature";

export async function GET(request: NextRequest) {
  const cid = request.nextUrl.searchParams.get("cid");
  const lid = request.nextUrl.searchParams.get("lid");
  const sig = request.nextUrl.searchParams.get("sig");

  const sigValid = Boolean(lid && verifyTrackingSignature(["unsub", cid || "", lid], sig));

  if (lid && sigValid) {
    try {
      await withResolvedTenant(request, async () => {
        const existingLead = await prisma.lead.findUnique({
          where: { id: lid },
          select: { id: true, emailOptOut: true, brandId: true, brandName: true },
        });
        if (existingLead && !existingLead.emailOptOut) {
          await prisma.lead.update({
            where: { id: lid },
            data: { emailOptOut: true },
          });
          await prisma.leadInteraction.create({
            data: {
              leadId: lid,
              type: "email_received",
              direction: "inbound",
              channel: "Email",
              summary: "Prospect Unsubscribed from Campaign Emails",
              outcome: "Unsubscribed (1-Click)",
              sentiment: "Cold / Uninterested / Price Blocked",
              brandId: existingLead.brandId || null,
              brandName: existingLead.brandName || null,
              actorName: "System Tracker",
              occurredAt: new Date(),
            },
          });
          if (cid) {
            await prisma.campaignExecutionLog.create({
              data: {
                campaignId: cid,
                leadId: lid,
                channel: "email",
                status: "unsubscribed",
                outcome: "Prospect Unsubscribed",
                actorName: "System Tracker",
              },
            });
          }
        }
      });
    } catch {
      // safe noop
    }
  }

  if (!sigValid) {
    return new NextResponse(
      `<!DOCTYPE html>
<html><head><title>Invalid Unsubscribe Link</title></head>
<body style="font-family:Arial,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;">
  <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;max-width:420px;text-align:center;">
    <h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">Invalid or Expired Link</h2>
    <p style="margin:0;color:#475569;font-size:14px;">This unsubscribe link could not be verified. Please reply STOP to any email to opt out.</p>
  </div>
</body></html>`,
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  return new NextResponse(
    `<!DOCTYPE html>
<html><head><title>Unsubscribed</title></head>
<body style="font-family:Arial,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;">
  <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;max-width:420px;text-align:center;">
    <h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">You've been unsubscribed</h2>
    <p style="margin:0;color:#475569;font-size:14px;">You will no longer receive campaign updates from this outreach sequence.</p>
  </div>
</body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

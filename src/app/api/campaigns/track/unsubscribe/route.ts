import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { verifyTrackingSignature } from "@/lib/trackingSignature";

function renderHtmlPage(title: string, body: string, status = 200) {
  return new NextResponse(
    `<!DOCTYPE html>
<html><head><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;">
  <div style="background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:32px;max-width:440px;width:100%;text-align:center;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
    ${body}
  </div>
</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

function validateUnsubRequest(sp: URLSearchParams) {
  const cid = sp.get("cid") || "";
  const lid = sp.get("lid") || "";
  const tenantParam = sp.get("tenant") || "";
  const sig = sp.get("sig") || "";
  const sigValid = Boolean(
    lid &&
      (verifyTrackingSignature(["unsub", cid, lid, tenantParam], sig) ||
        (!tenantParam && verifyTrackingSignature(["unsub", cid, lid], sig)))
  );
  return { cid, lid, tenantParam, sig, sigValid };
}

export async function GET(request: NextRequest) {
  const { cid, lid, tenantParam, sig, sigValid } = validateUnsubRequest(
    request.nextUrl.searchParams
  );

  if (!sigValid) {
    return renderHtmlPage(
      "Invalid Unsubscribe Link",
      `<h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">Invalid or Expired Link</h2>
       <p style="margin:0;color:#475569;font-size:14px;">This unsubscribe link could not be verified. Please reply STOP to any email to opt out.</p>`,
      400
    );
  }

  let brandLabel = "this outreach sequence";
  try {
    await withResolvedTenant(request, async () => {
      const lead = await prisma.lead.findUnique({
        where: { id: lid },
        select: { brandName: true, emailOptOut: true },
      });
      if (lead?.brandName) brandLabel = lead.brandName;
    });
  } catch {}

  const actionUrl = `${request.nextUrl.pathname}?cid=${encodeURIComponent(cid)}&lid=${encodeURIComponent(
    lid
  )}&tenant=${encodeURIComponent(tenantParam)}&sig=${encodeURIComponent(sig)}`;

  // Confirmation button prevents automated email security link scanners (Safe Links / Proofpoint) from triggering opt-outs on GET prefetch
  return renderHtmlPage(
    "Confirm Unsubscribe",
    `<h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">Unsubscribe from Emails</h2>
     <p style="margin:0 0 20px;color:#475569;font-size:14px;line-height:1.5;">
       Click below to confirm you no longer wish to receive campaign emails from <strong>${brandLabel
         .replace(/[<>&]/g, "")}</strong>.
     </p>
     <form method="POST" action="${actionUrl}">
       <button type="submit" style="padding:10px 22px;background:#4f46e5;color:#fff;border:none;border-radius:8px;font-weight:700;font-size:14px;cursor:pointer;">
         Confirm Unsubscribe
       </button>
     </form>`,
    200
  );
}

export async function POST(request: NextRequest) {
  const { cid, lid, sigValid } = validateUnsubRequest(request.nextUrl.searchParams);

  if (!sigValid || !lid) {
    return renderHtmlPage(
      "Invalid Unsubscribe Link",
      `<h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">Invalid or Expired Link</h2>
       <p style="margin:0;color:#475569;font-size:14px;">This unsubscribe link could not be verified.</p>`,
      400
    );
  }

  let processed = false;
  try {
    await withResolvedTenant(request, async () => {
      const existingLead = await prisma.lead.findUnique({
        where: { id: lid },
        select: { id: true, emailOptOut: true, brandId: true, brandName: true },
      });
      if (!existingLead) return;

      processed = true;
      if (!existingLead.emailOptOut) {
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
            outcome: "Unsubscribed (Confirmed)",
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
    processed = false;
  }

  if (!processed) {
    return renderHtmlPage(
      "Unable to Process Unsubscribe",
      `<h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">Temporary Error</h2>
       <p style="margin:0;color:#475569;font-size:14px;">We could not complete your unsubscribe request right now. Please try again or reply STOP to the email.</p>`,
      500
    );
  }

  return renderHtmlPage(
    "Unsubscribed",
    `<h2 style="margin:0 0 8px;color:#0f172a;font-size:18px;">You've been unsubscribed</h2>
     <p style="margin:0;color:#475569;font-size:14px;">You will no longer receive campaign updates from this outreach sequence.</p>`,
    200
  );
}

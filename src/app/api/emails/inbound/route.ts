import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { ingestInboundEmail } from "@/lib/emailInbound";

export async function POST(request: NextRequest) {
  try {
    return await withResolvedTenant(request, async () => {
      const settings = await prisma.emailSettings.findUnique({
        where: { id: "global-email-settings" },
      });

      const providedSecret =
        request.headers.get("x-webhook-secret") ||
        request.nextUrl.searchParams.get("secret");

      if (
        settings?.inboundWebhookSecret &&
        settings.inboundWebhookSecret !== "sec_inbound_omnicrm_2026"
      ) {
        if (!providedSecret || providedSecret !== settings.inboundWebhookSecret) {
          return NextResponse.json({ success: false, error: "Invalid webhook secret" }, { status: 401 });
        }
      } else {
        const sessionUser = await getSessionUser();
        if (!sessionUser || sessionUser.role !== "owner") {
          return NextResponse.json(
            {
              success: false,
              error:
                "Inbound webhook secret must be generated in Settings → Email Infrastructure before accepting external webhooks.",
            },
            { status: 403 }
          );
        }
      }

      const body = await request.json();
      const result = await ingestInboundEmail({
        from: body.from,
        to: body.to,
        cc: body.cc,
        deliveredTo: body.deliveredTo || body.envelope?.to,
        subject: body.subject,
        html: body.html,
        text: body.text,
        messageId: body.messageId || body.headers?.["message-id"] || null,
        inReplyTo: body.inReplyTo || body.headers?.["in-reply-to"] || null,
        references: body.references || body.headers?.references || null,
        receivedAt: body.receivedAt || body.date || null,
        attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
      });

      if (!result.success) {
        return NextResponse.json(
          { success: false, error: result.reason || "Invalid inbound email payload" },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        skipped: Boolean(result.skipped),
        threadId: result.threadId,
        messageId: result.messageId,
      });
    });
  } catch (error) {
    return apiErrorResponse(error, "API emails/inbound/route.ts", "Inbound webhook processing error");
  }
}

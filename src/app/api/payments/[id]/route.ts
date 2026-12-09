import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand } from "@/lib/accessControl";
import { resolveStructuredAttribution, recordLeadInteraction } from "@/lib/interactionLogger";
import { apiErrorResponse } from "@/lib/apiError";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
      return NextResponse.json(
        { success: false, error: "Only Agency Owners or Team Leads can update payment status." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const existing = await prisma.paymentLinkRecord.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Payment link not found" }, { status: 404 });
    }
    if (!(await canAccessBrand(sessionUser, existing.brandId, true))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    const body = await request.json();
    const nextStatus = String(body.status || existing.status);
    if (!["pending", "paid", "expired", "cancelled"].includes(nextStatus)) {
      return NextResponse.json({ success: false, error: "Invalid status" }, { status: 400 });
    }

    const updated = await prisma.paymentLinkRecord.update({
      where: { id },
      data: {
        status: nextStatus,
        paidAt: nextStatus === "paid" ? existing.paidAt || new Date() : null,
        notes: body.notes !== undefined ? String(body.notes || "").trim() || null : existing.notes,
      },
    });

    if (nextStatus === "paid" && existing.status !== "paid" && existing.leadId) {
      const attribution = await resolveStructuredAttribution({
        sessionUser,
        brandId: existing.brandId,
        brandName: existing.brandName,
        explicitPersona: existing.repPseudonym,
      });
      await recordLeadInteraction({
        leadId: existing.leadId,
        type: "payment_link",
        direction: "inbound",
        channel: "Payment",
        summary: `Payment Received ($${existing.amount.toLocaleString()}): ${existing.title}`,
        details: `Ref: ${existing.referenceCode}`,
        outcome: "Paid",
        brandId: attribution.brandId || existing.brandId,
        brandName: existing.brandName,
        repRealName: attribution.repRealName || sessionUser.realFullName,
        pseudonym: existing.repPseudonym,
        actorName: attribution.actorName,
      });

      try {
        const { createOrUpdateNotification } = await import("@/lib/notifications");
        const paidLead = await prisma.lead.findUnique({
          where: { id: existing.leadId },
          select: { id: true, closerId: true, authorName: true, phoneNumber: true },
        });
        await createOrUpdateNotification({
          dedupKey: `payment-paid-owner-${existing.id}`,
          roleScope: "owner",
          category: "payment_paid",
          severity: "success",
          title: `Payment Marked Paid: $${existing.amount.toLocaleString()}`,
          message: `${paidLead?.authorName || existing.clientName} paid "${existing.title}" (${existing.brandName || ""}).`,
          brandName: existing.brandName,
          leadId: existing.leadId,
          actionPhone: paidLead?.phoneNumber || existing.clientPhone || null,
        });
        if (paidLead?.closerId) {
          await createOrUpdateNotification({
            dedupKey: `payment-paid-rep-${existing.id}`,
            recipientId: paidLead.closerId,
            roleScope: "user",
            category: "payment_paid",
            severity: "success",
            title: `Payment Received: $${existing.amount.toLocaleString()} (${paidLead.authorName})`,
            message: `${paidLead.authorName} paid "${existing.title}".`,
            brandName: existing.brandName,
            leadId: existing.leadId,
            actionPhone: paidLead.phoneNumber || existing.clientPhone || null,
          });
        }
      } catch {}
    }

    return NextResponse.json({ success: true, paymentLink: updated });
  } catch (error) {
    return apiErrorResponse(error, "API payments/[id]/route.ts", "Failed to update payment link");
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can delete payment records." },
        { status: 403 }
      );
    }

    const { id } = await params;
    await prisma.paymentLinkRecord.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API payments/[id]/route.ts", "Failed to delete payment link");
  }
}

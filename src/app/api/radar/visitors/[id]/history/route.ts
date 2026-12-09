import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const currentVisitor = await prisma.liveVisitor.findUnique({
      where: { id },
      select: {
        id: true,
        brandId: true,
        brandName: true,
        assignedRepId: true,
        email: true,
        phone: true,
        authorName: true,
        referenceNumber: true,
        leadId: true,
      },
    });

    if (!currentVisitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }
    if (!(await canAccessVisitor(sessionUser, currentVisitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    const brandScopeFilter: any = currentVisitor.brandId
      ? { brandId: currentVisitor.brandId }
      : currentVisitor.brandName
      ? { brandName: currentVisitor.brandName }
      : {};

    // Check if linked to a Lead (strictly within the same brand)
    let matchingLead = currentVisitor.leadId
      ? await prisma.lead.findUnique({ where: { id: currentVisitor.leadId } }).catch(() => null)
      : null;

    if (matchingLead && currentVisitor.brandId && matchingLead.brandId && matchingLead.brandId !== currentVisitor.brandId) {
      matchingLead = null;
    }

    if (!matchingLead) {
      matchingLead = await prisma.lead.findFirst({
        where: {
          ...brandScopeFilter,
          OR: [
            { visitorId: currentVisitor.id },
            ...(currentVisitor.email ? [{ emailAddress: currentVisitor.email }] : []),
            ...(currentVisitor.phone ? [{ phoneNumber: currentVisitor.phone }] : []),
          ],
        },
      }).catch(() => null);
    }

    // Load settings for max history count
    const settings = await prisma.chatSettings.findUnique({
      where: { id: "global-chat-settings" },
    });
    const maxCount = settings?.maxPastSessionsDisplay || 5;

    // Build matching criteria
    const orConditions: any[] = [];
    if (currentVisitor.email) {
      orConditions.push({ email: currentVisitor.email });
    }
    if (currentVisitor.phone) {
      orConditions.push({ phone: currentVisitor.phone });
    }
    if (currentVisitor.referenceNumber) {
      orConditions.push({ referenceNumber: currentVisitor.referenceNumber });
    }
    if (currentVisitor.leadId) {
      orConditions.push({ leadId: currentVisitor.leadId });
    }
    if (matchingLead) {
      orConditions.push({ leadId: matchingLead.id });
      if (matchingLead.emailAddress) orConditions.push({ email: matchingLead.emailAddress });
      if (matchingLead.phoneNumber) orConditions.push({ phone: matchingLead.phoneNumber });
      if (matchingLead.visitorId && matchingLead.visitorId !== currentVisitor.id) {
        orConditions.push({ id: matchingLead.visitorId });
      }
    }

    // If no unique contact info or linked lead, return empty list
    if (orConditions.length === 0) {
      return NextResponse.json({ success: true, pastSessions: [] });
    }

    const pastVisitors = await prisma.liveVisitor.findMany({
      where: {
        id: { not: currentVisitor.id },
        ...brandScopeFilter,
        OR: orConditions,
      },
      orderBy: { createdAt: "desc" },
      take: maxCount,
      include: {
        chatMessages: {
          orderBy: { createdAt: "asc" },
          take: 50,
          select: {
            id: true,
            senderType: true,
            senderName: true,
            content: true,
            createdAt: true,
          },
        },
      },
    });

    const pastSessions = pastVisitors.map(pv => ({
      id: pv.id,
      createdAt: pv.createdAt.toISOString(),
      lastActive: pv.lastActive.toISOString(),
      status: pv.status,
      referenceNumber: pv.referenceNumber || null,
      brandName: pv.brandName || "Agency Brand",
      csatRating: pv.csatRating ?? null,
      resolutionDisposition: pv.resolutionDisposition || null,
      resolutionNotes: pv.resolutionNotes || null,
      assignedRepName: pv.assignedRepName || null,
      messageCount: pv.chatMessages.length,
      previewMessages: pv.chatMessages.map(m => ({
        id: m.id,
        senderType: m.senderType,
        senderName: m.senderName,
        content: m.content,
        timestamp: m.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      })),
    }));

    return NextResponse.json({
      success: true,
      pastSessions,
      totalPastCount: pastSessions.length,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/history/route.ts", "Failed to load past sessions");
  }
}

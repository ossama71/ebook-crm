import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessEmailThread, canAccessLead } from "@/lib/accessControl";
import { syncEmailMessagesToInteractionsForLead } from "@/lib/interactionLogger";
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
    const thread = await prisma.emailThread.findUnique({
      where: { id },
      include: {
        messages: {
          orderBy: { sentAt: "asc" },
        },
      },
    });

    if (!thread) {
      return NextResponse.json({ success: false, error: "Thread not found" }, { status: 404 });
    }

    if (!(await canAccessEmailThread(sessionUser, thread))) {
      return NextResponse.json({ success: false, error: "Forbidden: Access denied" }, { status: 403 });
    }

    return NextResponse.json({ success: true, thread });
  } catch (error) {
    return apiErrorResponse(error, "API emails/threads/[id]/route.ts", "Failed to load thread");
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const { id } = await params;
    const existing = await prisma.emailThread.findUnique({
      where: { id },
      select: { id: true, brandId: true, brandName: true, leadId: true, closerPersona: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Thread not found" }, { status: 404 });
    }
    if (!(await canAccessEmailThread(sessionUser, existing))) {
      return NextResponse.json({ success: false, error: "Forbidden: Access denied" }, { status: 403 });
    }

    const body = await request.json();
    const allowedFolders = new Set(["inbox", "sent", "drafts", "scheduled", "archive", "trash", "junk"]);
    if (body.folder !== undefined && !allowedFolders.has(String(body.folder))) {
      return NextResponse.json({ success: false, error: "Invalid email folder" }, { status: 400 });
    }

    let linkedLeadForSync: {
      id: string;
      emailAddress: string;
      brandId: string | null;
      brandName: string;
      closerId: string | null;
      closerPersona: string;
    } | null = null;
    if (body.leadId !== undefined && body.leadId !== null && String(body.leadId).trim()) {
      const targetLead = await prisma.lead.findUnique({
        where: { id: String(body.leadId).trim() },
        select: {
          id: true,
          emailAddress: true,
          brandId: true,
          brandName: true,
          closerId: true,
          closerPersona: true,
          pipelineStage: true,
        },
      });
      if (!targetLead || !(await canAccessLead(sessionUser, targetLead))) {
        return NextResponse.json({ success: false, error: "Forbidden: Lead access denied" }, { status: 403 });
      }
      linkedLeadForSync = targetLead;
    }

    const updated = await prisma.emailThread.update({
      where: { id },
      data: {
        folder: body.folder !== undefined ? String(body.folder) : undefined,
        unread: body.unread !== undefined ? Boolean(body.unread) : undefined,
        isFlagged: body.isFlagged !== undefined ? Boolean(body.isFlagged) : undefined,
        ...(linkedLeadForSync ? { leadId: linkedLeadForSync.id } : {}),
      },
    });

    if (linkedLeadForSync) {
      await syncEmailMessagesToInteractionsForLead(linkedLeadForSync).catch(() => {});
    }

    return NextResponse.json({ success: true, thread: updated });
  } catch (error) {
    return apiErrorResponse(error, "API emails/threads/[id]/route.ts", "Failed to update thread");
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const thread = await prisma.emailThread.findUnique({ where: { id } });

    if (!thread) {
      return NextResponse.json({ success: false, error: "Thread not found" }, { status: 404 });
    }
    if (!(await canAccessEmailThread(sessionUser, thread))) {
      return NextResponse.json({ success: false, error: "Forbidden: Access denied" }, { status: 403 });
    }

    if (thread.folder !== "trash") {
      // Move to trash (any staff can archive/trash)
      await prisma.emailThread.update({
        where: { id },
        data: { folder: "trash" },
      });
      return NextResponse.json({ success: true, message: "Thread moved to trash" });
    }

    // Permanent delete if already in trash -> strictly Owner only
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can permanently delete email threads." },
        { status: 403 }
      );
    }
    await prisma.emailThread.delete({ where: { id } });
    return NextResponse.json({ success: true, message: "Thread permanently deleted" });
  } catch (error) {
    return apiErrorResponse(error, "API emails/threads/[id]/route.ts", "Failed to delete thread");
  }
}

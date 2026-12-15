import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessEmailThread } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const { threadIds, action, folder } = body;

    const allowedActions = new Set([
      "mark_read",
      "mark_unread",
      "flag",
      "unflag",
      "move_folder",
      "delete",
      "permanent_delete",
      "empty_trash",
    ]);
    if (!allowedActions.has(String(action))) {
      return NextResponse.json({ success: false, error: "Invalid batch action" }, { status: 400 });
    }

    if (action === "empty_trash") {
      if (sessionUser.role !== "owner") {
        return NextResponse.json(
          { success: false, error: "Only the Company Owner can empty Trash." },
          { status: 403 }
        );
      }
      const deleted = await prisma.emailThread.deleteMany({
        where: { folder: "trash" },
      });
      return NextResponse.json({ success: true, count: deleted.count });
    }

    if (!Array.isArray(threadIds) || threadIds.length === 0) {
      return NextResponse.json({ success: false, error: "threadIds array is required" }, { status: 400 });
    }
    if (threadIds.length > 500) {
      return NextResponse.json({ success: false, error: "Batch size limited to 500 threads at a time" }, { status: 400 });
    }

    const allowedFolders = new Set(["inbox", "sent", "drafts", "scheduled", "archive", "trash", "junk"]);
    if (action === "move_folder" && (!folder || !allowedFolders.has(String(folder)))) {
      return NextResponse.json({ success: false, error: "Valid target folder is required" }, { status: 400 });
    }

    if (action === "permanent_delete" && sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner can permanently delete email threads." },
        { status: 403 }
      );
    }

    const candidateThreads = await prisma.emailThread.findMany({
      where: { id: { in: threadIds.map(String) } },
      select: { id: true, brandId: true, brandName: true, leadId: true, closerPersona: true },
    });

    const authorizedIds: string[] = [];
    for (const thread of candidateThreads) {
      if (await canAccessEmailThread(sessionUser, thread)) {
        authorizedIds.push(thread.id);
      }
    }

    if (authorizedIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "Forbidden: No accessible email threads found." },
        { status: 403 }
      );
    }

    if (action === "mark_read") {
      await prisma.emailThread.updateMany({
        where: { id: { in: authorizedIds } },
        data: { unread: false },
      });
    } else if (action === "mark_unread") {
      await prisma.emailThread.updateMany({
        where: { id: { in: authorizedIds } },
        data: { unread: true },
      });
    } else if (action === "flag") {
      await prisma.emailThread.updateMany({
        where: { id: { in: authorizedIds } },
        data: { isFlagged: true },
      });
    } else if (action === "unflag") {
      await prisma.emailThread.updateMany({
        where: { id: { in: authorizedIds } },
        data: { isFlagged: false },
      });
    } else if (action === "move_folder" && folder) {
      await prisma.emailThread.updateMany({
        where: { id: { in: authorizedIds } },
        data: { folder },
      });
    } else if (action === "delete") {
      await prisma.emailThread.updateMany({
        where: { id: { in: authorizedIds } },
        data: { folder: "trash" },
      });
    } else if (action === "permanent_delete") {
      const deleted = await prisma.emailThread.deleteMany({
        where: { id: { in: authorizedIds }, folder: "trash" },
      });
      return NextResponse.json({ success: true, count: deleted.count });
    }

    return NextResponse.json({ success: true, count: authorizedIds.length });
  } catch (error) {
    return apiErrorResponse(error, "API emails/threads/batch/route.ts", "Batch operation failed");
  }
}

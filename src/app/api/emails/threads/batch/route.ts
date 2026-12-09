import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { threadIds, action, folder } = body;

    if (!Array.isArray(threadIds) || threadIds.length === 0) {
      return NextResponse.json({ success: false, error: "threadIds array is required" }, { status: 400 });
    }

    if (action === "mark_read") {
      await prisma.emailThread.updateMany({
        where: { id: { in: threadIds } },
        data: { unread: false },
      });
    } else if (action === "mark_unread") {
      await prisma.emailThread.updateMany({
        where: { id: { in: threadIds } },
        data: { unread: true },
      });
    } else if (action === "flag") {
      await prisma.emailThread.updateMany({
        where: { id: { in: threadIds } },
        data: { isFlagged: true },
      });
    } else if (action === "unflag") {
      await prisma.emailThread.updateMany({
        where: { id: { in: threadIds } },
        data: { isFlagged: false },
      });
    } else if (action === "move_folder" && folder) {
      await prisma.emailThread.updateMany({
        where: { id: { in: threadIds } },
        data: { folder },
      });
    } else if (action === "delete") {
      // If moving to trash
      await prisma.emailThread.updateMany({
        where: { id: { in: threadIds } },
        data: { folder: "trash" },
      });
    } else if (action === "permanent_delete") {
      await prisma.emailThread.deleteMany({
        where: { id: { in: threadIds } },
      });
    }

    return NextResponse.json({ success: true, count: threadIds.length });
  } catch (error) {
    return apiErrorResponse(error, "API emails/threads/batch/route.ts", "Batch operation failed");
  }
}

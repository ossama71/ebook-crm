import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getSessionUser,
  hashPassword,
  invalidateSessionUserCache,
  verifyPassword,
} from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        { success: false, error: "Your session has expired. Please sign in again." },
        { status: 401 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid request payload." },
        { status: 400 }
      );
    }

    const currentPassword =
      typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword =
      typeof body?.newPassword === "string" ? body.newPassword : "";
    const confirmPassword =
      typeof body?.confirmPassword === "string" ? body.confirmPassword : undefined;

    if (!currentPassword) {
      return NextResponse.json(
        { success: false, error: "Please enter your current password." },
        { status: 400 }
      );
    }

    if (!newPassword || !newPassword.trim()) {
      return NextResponse.json(
        { success: false, error: "Please enter a new password." },
        { status: 400 }
      );
    }

    if (newPassword.length < 6) {
      return NextResponse.json(
        { success: false, error: "New password must be at least 6 characters long." },
        { status: 400 }
      );
    }

    if (newPassword.length > 128) {
      return NextResponse.json(
        { success: false, error: "New password cannot exceed 128 characters." },
        { status: 400 }
      );
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return NextResponse.json(
        { success: false, error: "New password and confirmation do not match." },
        { status: 400 }
      );
    }

    if (newPassword === currentPassword) {
      return NextResponse.json(
        {
          success: false,
          error: "New password must be different from your current password.",
        },
        { status: 400 }
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: {
        id: true,
        passwordHash: true,
        isActive: true,
      },
    });

    if (!dbUser) {
      return NextResponse.json(
        { success: false, error: "Account record could not be found." },
        { status: 404 }
      );
    }

    if (dbUser.isActive === false) {
      return NextResponse.json(
        {
          success: false,
          error: "This account is deactivated. Please contact your company owner.",
        },
        { status: 403 }
      );
    }

    const matchesCurrent = await verifyPassword(currentPassword, dbUser.passwordHash);
    if (!matchesCurrent) {
      return NextResponse.json(
        { success: false, error: "Current password is incorrect." },
        { status: 400 }
      );
    }

    const nextHash = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: dbUser.id },
      data: { passwordHash: nextHash },
    });

    invalidateSessionUserCache(sessionUser.tenantId, sessionUser.id);

    return NextResponse.json({
      success: true,
      message: "Your password has been updated successfully.",
    });
  } catch (error) {
    return apiErrorResponse(
      error,
      "Unable to update your password right now. Please try again."
    );
  }
}

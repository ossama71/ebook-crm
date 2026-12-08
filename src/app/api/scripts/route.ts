import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    // Personal scripts per user, completely blank by default (zero seeded presets)
    const scripts = await prisma.cannedScript.findMany({
      where: { userId: sessionUser.id },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({
      success: true,
      scripts,
    });
  } catch (error) {
    return apiErrorResponse(error, "API scripts/route.ts", "Failed to load scripts");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { shortcut, title, content } = body;

    if (!shortcut?.trim() || !title?.trim() || !content?.trim()) {
      return NextResponse.json(
        { success: false, error: "Shortcut, title, and content are required" },
        { status: 400 }
      );
    }

    const script = await prisma.cannedScript.create({
      data: {
        userId: sessionUser.id,
        shortcut: shortcut.trim().startsWith("/") ? shortcut.trim().toLowerCase() : `/${shortcut.trim().toLowerCase()}`,
        title: title.trim(),
        category: "Personal",
        content: content.trim(),
      },
    });

    return NextResponse.json({
      success: true,
      script,
    });
  } catch (error) {
    return apiErrorResponse(error, "API scripts/route.ts", "Failed to create script");
  }
}

export async function PUT(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { id, shortcut, title, content } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: "Script ID is required" }, { status: 400 });
    }

    const existing = await prisma.cannedScript.findUnique({ where: { id } });
    if (!existing || existing.userId !== sessionUser.id) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const updated = await prisma.cannedScript.update({
      where: { id },
      data: {
        shortcut: shortcut ? (shortcut.trim().startsWith("/") ? shortcut.trim().toLowerCase() : `/${shortcut.trim().toLowerCase()}`) : undefined,
        title: title?.trim() || undefined,
        content: content?.trim() || undefined,
      },
    });

    return NextResponse.json({
      success: true,
      script: updated,
    });
  } catch (error) {
    return apiErrorResponse(error, "API scripts/route.ts", "Failed to update script");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "Script ID is required" }, { status: 400 });
    }

    const existing = await prisma.cannedScript.findUnique({ where: { id } });
    if (!existing || existing.userId !== sessionUser.id) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    await prisma.cannedScript.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: "Script deleted",
    });
  } catch (error) {
    return apiErrorResponse(error, "API scripts/route.ts", "Failed to delete script");
  }
}

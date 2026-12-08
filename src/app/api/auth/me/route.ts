import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ success: false, user: null }, { status: 401 });
    }

    let assignedBrandIds: string[] = [];
    if (user.assignedBrandIds) {
      try {
        const parsed = JSON.parse(user.assignedBrandIds);
        if (Array.isArray(parsed)) assignedBrandIds = parsed;
      } catch {
        assignedBrandIds = [];
      }
    }

    return NextResponse.json({
      success: true,
      user: {
        ...user,
        assignedBrandIds,
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "GET /api/auth/me", "Unable to verify current session.");
  }
}

import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getTenantById } from "@/lib/masterDb";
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

    const tenant = user.tenantId ? await getTenantById(user.tenantId).catch(() => null) : null;

    return NextResponse.json({
      success: true,
      user: {
        ...user,
        assignedBrandIds,
        agencyName: tenant?.name || null,
        tenantSlug: tenant?.slug || null,
        dbMode: tenant?.dbMode || "managed",
        storageMode: tenant?.storageMode || "local",
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "GET /api/auth/me", "Unable to verify current session.");
  }
}

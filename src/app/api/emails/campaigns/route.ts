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

    const campaigns = await prisma.dbEmailCampaign.findMany({
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ success: true, campaigns });
  } catch (error) {
    return apiErrorResponse(error, "API emails/campaigns/route.ts", "Failed to load campaigns");
  }
}

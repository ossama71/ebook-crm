import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getAllowedBrandIds } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role === "marketer") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const allowedBrands = await getAllowedBrandIds(sessionUser);
    let whereClause: any = {};
    if (allowedBrands !== null) {
      const brandNames = allowedBrands.length
        ? (
            await prisma.brand.findMany({
              where: { id: { in: allowedBrands } },
              select: { name: true },
            })
          ).map((b) => b.name)
        : [];
      whereClause = {
        OR: [{ targetBrand: "All Brands" }, ...(brandNames.length ? [{ targetBrand: { in: brandNames } }] : [])],
      };
    }

    const campaigns = await prisma.dbEmailCampaign.findMany({
      where: whereClause,
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ success: true, campaigns });
  } catch (error) {
    return apiErrorResponse(error, "API emails/campaigns/route.ts", "Failed to load campaigns");
  }
}

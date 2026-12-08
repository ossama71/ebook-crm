import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function PUT(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      brandId,
      repPseudonym,
      repTitle,
      repEmail,
      repPhone,
      signatureText,
      signatureDataUrl,
      saveAsBrandDefault,
    } = body;

    if (!brandId) {
      return NextResponse.json({ success: false, error: "Brand ID is required" }, { status: 400 });
    }

    const existing = await prisma.contractBrandSetup.findFirst({
      where: { brandId, userId: sessionUser.id },
    });

    const dataPayload = {
      repPseudonym: String(repPseudonym || "").trim(),
      repTitle: repTitle?.trim() || null,
      repEmail: repEmail?.trim() || null,
      repPhone: repPhone?.trim() || null,
      signatureText: signatureText?.trim() || null,
      signatureDataUrl: signatureDataUrl || null,
    };

    const saved = existing
      ? await prisma.contractBrandSetup.update({
          where: { id: existing.id },
          data: dataPayload,
        })
      : await prisma.contractBrandSetup.create({
          data: {
            brandId,
            userId: sessionUser.id,
            ...dataPayload,
          },
        });

    if (
      saveAsBrandDefault &&
      (sessionUser.role === "owner" || sessionUser.role === "sales_lead")
    ) {
      const existingDefault = await prisma.contractBrandSetup.findFirst({
        where: { brandId, userId: null },
      });
      if (existingDefault) {
        await prisma.contractBrandSetup.update({
          where: { id: existingDefault.id },
          data: dataPayload,
        });
      } else {
        await prisma.contractBrandSetup.create({
          data: {
            brandId,
            userId: null,
            ...dataPayload,
          },
        });
      }
    }

    return NextResponse.json({ success: true, setup: saved });
  } catch (error) {
    return apiErrorResponse(error, "API contracts/brand-setup/route.ts", "Failed to save brand setup");
  }
}

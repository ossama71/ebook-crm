import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getAllowedBrandIds, safeJsonParse } from "@/lib/accessControl";
import { inspectUploadedPdf } from "@/lib/contractPdf";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const allowedBrands = await getAllowedBrandIds(sessionUser);
    const brandFilter = allowedBrands !== null ? { id: { in: allowedBrands } } : {};
    const templateFilter =
      allowedBrands !== null
        ? { OR: [{ brandId: null }, { brandId: { in: allowedBrands } }] }
        : {};
    const dispatchFilter =
      allowedBrands === null
        ? {}
        : sessionUser.role === "sales_lead"
        ? { OR: [{ brandId: { in: allowedBrands } }, { sentByUserId: sessionUser.id }] }
        : { sentByUserId: sessionUser.id };

    const [rawTemplates, brands, userPersonas, setups, dispatches] = await Promise.all([
      prisma.contractTemplate.findMany({
        where: templateFilter,
        orderBy: { createdAt: "desc" },
      }),
      prisma.brand.findMany({
        where: brandFilter,
        orderBy: { name: "asc" },
      }),
      prisma.brandPersona.findMany({
        where: { userId: sessionUser.id },
      }),
      prisma.contractBrandSetup.findMany({
        where: {
          OR: [{ userId: sessionUser.id }, { userId: null }],
        },
      }),
      prisma.contractDispatchLog.findMany({
        where: dispatchFilter,
        orderBy: { sentAt: "desc" },
        take: 100,
      }),
    ]);

    const templates = rawTemplates.map((t) => {
      const parsed = safeJsonParse<any[]>(t.placeholdersJson, []);
      return {
        ...t,
        placeholders: Array.isArray(parsed) ? parsed : [],
      };
    });

    const fallbackPseudo =
      sessionUser.westernPersonaName && sessionUser.westernPersonaName !== "Pending Assignment"
        ? sessionUser.westernPersonaName
        : sessionUser.realFullName;

    const brandSetups = brands.map((b) => {
      const userSetup = setups.find((s) => s.brandId === b.id && s.userId === sessionUser.id);
      const defaultSetup = setups.find((s) => s.brandId === b.id && s.userId === null);
      const persona = userPersonas.find((p) => p.brandId === b.id);
      const chosen = userSetup || defaultSetup;

      return {
        id: chosen?.id,
        brandId: b.id,
        brandName: b.name,
        brandLegalEntity: b.legalEntityName,
        brandAddress: [b.registeredAddress, b.registeredCity, b.registeredState, b.registeredZip]
          .filter(Boolean)
          .join(", "),
        repPseudonym:
          chosen?.repPseudonym || persona?.pseudonymName || fallbackPseudo || "",
        repTitle:
          chosen?.repTitle ||
          persona?.pseudonymTitle ||
          b.defaultSignerTitle ||
          "Senior Acquisitions Director",
        repEmail:
          chosen?.repEmail ||
          persona?.brandEmail ||
          b.officialContractsEmail ||
          b.officialSupportEmail ||
          "",
        repPhone:
          chosen?.repPhone ||
          persona?.virtualPhoneDid ||
          sessionUser.virtualPhoneDid ||
          b.officialPhoneDid ||
          "",
        signatureText:
          chosen?.signatureText ||
          chosen?.repPseudonym ||
          persona?.pseudonymName ||
          fallbackPseudo ||
          "",
        signatureDataUrl: chosen?.signatureDataUrl || null,
        hasCustomSetup: Boolean(userSetup),
      };
    });

    return NextResponse.json({
      success: true,
      templates,
      brandSetups,
      dispatches,
    });
  } catch (error) {
    return apiErrorResponse(error, "API contracts/route.ts", "Failed to load contracts");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can upload contract templates." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const {
      title,
      contractType,
      description,
      brandId,
      fileUrl,
      fileName,
      fileSize,
      placeholders,
      defaultTerms,
    } = body;

    if (!title?.trim()) {
      return NextResponse.json({ success: false, error: "Contract title is required" }, { status: 400 });
    }
    if (!fileUrl?.trim() || !fileName?.trim()) {
      return NextResponse.json({ success: false, error: "Please upload a PDF file" }, { status: 400 });
    }

    let pageCount = 1;
    let formFieldNames: string[] = [];
    try {
      const inspected = await inspectUploadedPdf(fileUrl);
      pageCount = inspected.pageCount;
      formFieldNames = inspected.formFieldNames;
    } catch {
      return NextResponse.json(
        { success: false, error: "Uploaded file could not be read as a valid PDF" },
        { status: 400 }
      );
    }

    const created = await prisma.contractTemplate.create({
      data: {
        title: title.trim(),
        contractType: contractType?.trim() || "Agreement",
        description: description?.trim() || null,
        brandId: brandId && brandId !== "all" ? brandId : null,
        fileUrl: fileUrl.trim(),
        fileName: fileName.trim(),
        fileSize: fileSize || "PDF",
        pageCount,
        placeholdersJson: JSON.stringify(Array.isArray(placeholders) ? placeholders : []),
        defaultTerms: defaultTerms?.trim() || null,
        createdById: sessionUser.id,
        createdByName: sessionUser.realFullName,
        isActive: true,
      },
    });

    return NextResponse.json({
      success: true,
      template: {
        ...created,
        placeholders: Array.isArray(placeholders) ? placeholders : [],
      },
      formFieldNames,
    });
  } catch (error) {
    return apiErrorResponse(error, "API contracts/route.ts", "Failed to create contract");
  }
}

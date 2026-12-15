import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";
import { verifyTrackingSignature } from "@/lib/trackingSignature";

const PIXEL_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const action = sp.get("action") || "open";
  const mid = sp.get("mid");
  const tenantParam = sp.get("tenant") || "";
  const sig = sp.get("sig") || "";

  if (action === "click") {
    const rawUrl = sp.get("url") || "";
    const sigValid = Boolean(
      mid &&
        rawUrl &&
        verifyTrackingSignature(["1on1-click", mid, tenantParam, rawUrl], sig)
    );
    let safeRedirectUrl: URL = new URL("/", request.url);
    if (sigValid && /^https?:\/\//i.test(rawUrl)) {
      try {
        safeRedirectUrl = new URL(rawUrl);
      } catch {}
    }

    if (sigValid && mid) {
      try {
        await withResolvedTenant(request, async () => {
          await prisma.emailMessage.updateMany({
            where: {
              id: mid,
              senderType: "closer",
              status: { in: ["delivered", "opened", "clicked"] },
            },
            data: {
              status: "clicked",
              lastOpenedAt: new Date(),
            },
          });
        });
      } catch {}
    }

    return NextResponse.redirect(safeRedirectUrl, 302);
  }

  const openSigValid = Boolean(
    mid &&
      (!sig
        ? process.env.NODE_ENV !== "production"
        : verifyTrackingSignature(["1on1-open", mid, tenantParam], sig))
  );

  if (mid && openSigValid) {
    try {
      await withResolvedTenant(request, async () => {
        // Keep "clicked" status intact if already clicked; otherwise mark "opened"
        await prisma.emailMessage.updateMany({
          where: {
            id: mid,
            senderType: "closer",
            status: { in: ["delivered", "opened"] },
          },
          data: {
            status: "opened",
            openCount: { increment: 1 },
            lastOpenedAt: new Date(),
          },
        });
        await prisma.emailMessage.updateMany({
          where: {
            id: mid,
            senderType: "closer",
            status: "clicked",
          },
          data: {
            openCount: { increment: 1 },
            lastOpenedAt: new Date(),
          },
        });
      });
    } catch {
      // Never break pixel response
    }
  }

  return new NextResponse(PIXEL_GIF, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    },
  });
}

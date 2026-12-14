import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";

const PIXEL_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

export async function GET(request: NextRequest) {
  const mid = request.nextUrl.searchParams.get("mid");

  if (mid) {
    try {
      await withResolvedTenant(request, async () => {
        await prisma.emailMessage.updateMany({
          where: {
            id: mid,
            senderType: "closer",
            status: { in: ["delivered", "opened", "clicked"] },
          },
          data: {
            status: "opened",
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

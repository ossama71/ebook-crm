import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessVisitor } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const visitor = await prisma.liveVisitor.findUnique({
      where: { id },
    });

    if (!visitor) {
      return NextResponse.json({ success: false, error: "Visitor not found" }, { status: 404 });
    }
    if (!(await canAccessVisitor(sessionUser, visitor))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    const body = await request.json();
    const { books, closerNotes } = body;

    // 1. Update LiveVisitor in PostgreSQL
    const updatedVisitor = await prisma.liveVisitor.update({
      where: { id },
      data: {
        booksJson: Array.isArray(books) ? JSON.stringify(books) : undefined,
        closerNotes: typeof closerNotes === "string" ? closerNotes : undefined,
        lastActive: new Date(),
      },
    });

    // 2. If linked to an existing Lead, synchronize BookProject and Lead keyHurdleNote (scoped by brandId)
    const matchingLead = await prisma.lead.findFirst({
      where: {
        ...(visitor.brandId ? { brandId: visitor.brandId } : {}),
        OR: [
          { visitorId: visitor.id },
          ...(visitor.email ? [{ emailAddress: visitor.email }] : []),
          ...(visitor.phone ? [{ phoneNumber: visitor.phone }] : []),
        ],
      },
      include: { books: true },
    });

    if (matchingLead) {
      if (typeof closerNotes === "string") {
        await prisma.lead.update({
          where: { id: matchingLead.id },
          data: { keyHurdleNote: closerNotes },
        });
      }

      if (Array.isArray(books) && books.length > 0) {
        // Upsert book projects
        for (const b of books) {
          const existingBook = matchingLead.books.find(eb => eb.id === b.id || eb.title.toLowerCase() === b.title.toLowerCase());
          if (existingBook) {
            await prisma.bookProject.update({
              where: { id: existingBook.id },
              data: {
                title: b.title,
                genre: b.genre || matchingLead.genre,
                currentStage: b.currentStage || "Drafting",
                estimatedWordCount: Number(b.estimatedWordCount) || 0,
                publishingGoal: b.publishingGoal || undefined,
              },
            });
          } else {
            await prisma.bookProject.create({
              data: {
                leadId: matchingLead.id,
                title: b.title,
                genre: b.genre || matchingLead.genre,
                currentStage: b.currentStage || "Drafting",
                estimatedWordCount: Number(b.estimatedWordCount) || 0,
                publishingGoal: b.publishingGoal || undefined,
              },
            });
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      visitor: updatedVisitor,
    });
  } catch (error) {
    return apiErrorResponse(error, "API radar/visitors/[id]/dossier/route.ts", "Failed to update dossier");
  }
}

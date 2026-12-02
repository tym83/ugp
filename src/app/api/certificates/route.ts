import { NextRequest, NextResponse } from "next/server";
import { organizerEvent } from "../offline/guard";
import { prisma } from "@/lib/prisma";
import { buildEventSnapshot, categoryLabel } from "@/lib/domain/snapshot";
import { certificateEntries, type CertificateEntry } from "@/lib/certificates/entries";
import { generateCertificates } from "@/lib/certificates/pdf";
import { certificateTexts as t } from "@/lib/certificates/texts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams;
  const access = await organizerEvent(query.get("eventId"));
  if (access instanceof NextResponse) return access;
  const event = await prisma.event.findUniqueOrThrow({ where: { id: access.eventId } });
  const categoryId = query.get("categoryId");
  const category = categoryId ? await prisma.category.findFirst({
    where: { id: categoryId, eventId: event.id, mergedIntoId: null },
  }) : null;
  if (categoryId && !category) return NextResponse.json({ error: t.missingCategory }, { status: 404 });
  let entries: CertificateEntry[];
  if (query.get("blank") === "1") {
    const place = query.get("place") ?? "1";
    if (place !== "1" && place !== "2" && place !== "3") {
      return NextResponse.json({ error: t.invalidPlace }, { status: 400 });
    }
    entries = [{ place: Number(place) as 1 | 2 | 3, name: "", club: "", category: category ? categoryLabel(category) : "" }];
  } else {
    const snapshot = await buildEventSnapshot(event.id, category ? { categoryId: category.id } : undefined);
    entries = certificateEntries(snapshot.categories);
    if (!entries.length) return NextResponse.json({ error: t.noWinners }, { status: 409 });
  }
  const pdf = await generateCertificates({
    name: event.name, date: event.date,
    venue: [event.city, event.venue, event.address].filter(Boolean).join(", "),
  }, entries);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="certificates.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}

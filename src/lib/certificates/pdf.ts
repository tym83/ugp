import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, PageSizes, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { fitText } from "./fit-text";
import type { CertificateEntry } from "./entries";
import { certificateTexts as t } from "./texts";

export type CertificateEvent = { name: string; date: Date; venue: string };

/** All measurements are PDF points. Keep printable content within office-printer margins. */
export const LAYOUT = {
  width: PageSizes.A4[1], height: PageSizes.A4[0],
  margin: 24, frame: 5, textWidth: 720,
  logo: { x: 48, y: 453, width: 145, height: 79 },
  titleY: 476, titleSize: 43,
  eventY: 435, eventSize: 22,
  placeY: 337, placeSize: 78, placeLabelY: 312,
  awardY: 281, nameY: 239, nameSize: 32, clubY: 210, clubSize: 17,
  categoryLabelY: 178, categoryY: 153, categorySize: 20,
  venueY: 119, venueSize: 13,
  signatureY: 68, signatureLabelY: 49,
} as const;

export async function generateCertificates(event: CertificateEvent, entries: CertificateEntry[]): Promise<Uint8Array> {
  if (!entries.length) throw new Error("No certificate pages");
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const asset = (relative: string) => readFile(path.join(process.cwd(), "public", relative));
  const [headingBytes, bodyBytes, logoBytes, frameBytes] = await Promise.all([
    asset("fonts/certificates/RussoOne-Regular.ttf"), asset("fonts/certificates/Lato-Regular.ttf"),
    asset("brand/logo-cover.png"), asset("brand/concrete-dark.jpg"),
  ]);
  const heading = await doc.embedFont(headingBytes, { subset: true });
  const body = await doc.embedFont(bodyBytes, { subset: true });
  const logo = await doc.embedPng(logoBytes);
  const frame = await doc.embedJpg(frameBytes);
  doc.setTitle(`${t.title} — ${event.name}`);
  doc.setAuthor("Underground Grappling");
  const l = LAYOUT;
  const ink = rgb(0.12, 0.12, 0.12);
  for (const entry of entries) {
    const page = doc.addPage([l.width, l.height]);
    const center = (text: string, y: number, size: number, font: PDFFont = body, width: number = l.textWidth, x: number = l.width / 2) => {
      const fitted = fitText(text, font, width, size);
      page.drawText(fitted.text, { x: x - fitted.width / 2, y, size: fitted.size, font, color: ink });
    };
    // Only the thin perimeter receives dark ink; the central area remains white.
    page.drawImage(frame, { x: l.margin, y: l.margin, width: l.width - 2 * l.margin, height: l.height - 2 * l.margin });
    page.drawRectangle({ x: l.margin + l.frame, y: l.margin + l.frame, width: l.width - 2 * (l.margin + l.frame), height: l.height - 2 * (l.margin + l.frame), color: rgb(1, 1, 1) });
    page.drawImage(logo, l.logo);
    center(t.title, l.titleY, l.titleSize, heading, 500, 515);
    center(event.name, l.eventY, l.eventSize, heading);
    center(String(entry.place), l.placeY, l.placeSize, heading);
    center(t.place, l.placeLabelY, 16, heading);
    center(t.awarded, l.awardY, 12);
    if (entry.name) center(entry.name, l.nameY, l.nameSize, heading);
    else page.drawLine({ start: { x: 120, y: l.nameY - 4 }, end: { x: l.width - 120, y: l.nameY - 4 }, thickness: 0.6, color: ink });
    if (entry.club) center(entry.club, l.clubY, l.clubSize);
    else if (!entry.name) page.drawLine({ start: { x: 200, y: l.clubY - 4 }, end: { x: l.width - 200, y: l.clubY - 4 }, thickness: 0.4, color: ink });
    center(t.category, l.categoryLabelY, 10);
    if (entry.category) center(entry.category, l.categoryY, l.categorySize);
    else page.drawLine({ start: { x: 120, y: l.categoryY - 4 }, end: { x: l.width - 120, y: l.categoryY - 4 }, thickness: 0.4, color: ink });
    center([event.date.toLocaleDateString("ru-RU", { timeZone: "UTC" }), event.venue].filter(Boolean).join(" · "), l.venueY, l.venueSize);
    for (const [x, label] of [[215, t.chiefJudge], [625, t.organizer]] as const) {
      page.drawLine({ start: { x: x - 100, y: l.signatureY }, end: { x: x + 100, y: l.signatureY }, thickness: 0.6, color: ink });
      center(label, l.signatureLabelY, 12, body, 200, x);
    }
  }
  return doc.save();
}

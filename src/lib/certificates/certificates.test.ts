import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import { certificateEntries } from "./entries";
import { fixtureCategory as cat, fixtureEvent, fixtureMatch } from "./fixtures";
import { fitText } from "./fit-text";
import { generateCertificates, LAYOUT } from "./pdf";
import { placementsFromCategory } from "../domain/placement";

describe("certificate podium", () => {
  it("includes both semifinal losers and agrees with team placements", () => {
    const entries = certificateEntries([cat]);
    expect(entries.map((e) => e.place)).toEqual([1, 2, 3, 3]);
    expect(entries.map((e) => e.name)).toEqual(["a", "b", "c", "d"].map((id) => cat.athletes[id].name));
    const placements = placementsFromCategory({ bracketType: cat.bracketType, isAbsolute: false }, cat.matches.map((m) => ({
      roundNumber: m.round, positionInRound: m.pos, isBronzeMatch: m.bronze, isRoundRobin: m.rr,
      status: m.status, winnerAthleteId: m.winner, loserAthleteId: m.loser,
      slotAAthleteId: m.a, slotBAthleteId: m.b,
    })), (id) => ({ clubId: id, clubName: cat.athletes[id].name }));
    expect(entries.map((e) => [e.name, e.place])).toEqual(placements.map((p) => [p.clubName, p.place]));
  });
  it("uses only the bronze bout winner when one exists", () => {
    expect(certificateEntries([{ ...cat, matches: [...cat.matches, { ...fixtureMatch("c", "d"), bronze: true }] }]).map((e) => e.place)).toEqual([1, 2, 3]);
  });
  it("does not invent bronze winners while their bout is pending", () => {
    expect(certificateEntries([{ ...cat, matches: [...cat.matches, { ...fixtureMatch("c", "d"), bronze: true, status: "PENDING", winner: null }] }]).map((e) => e.place)).toEqual([1, 2]);
  });
  it("withholds incomplete elimination results", () => {
    expect(certificateEntries([{ ...cat, matches: cat.matches.map((m) => ({ ...m, status: "PENDING" })) }])).toEqual([]);
  });
  it("honors manual round robin places and withholds unresolved ties", () => {
    const rr = { ...cat, bracketType: "ROUND_ROBIN", matches: [fixtureMatch("a", "b"), fixtureMatch("b", "c"), fixtureMatch("c", "a")].map((m) => ({ ...m, rr: true })) };
    expect(certificateEntries([rr])).toEqual([]);
    expect(certificateEntries([{ ...rr, placesOverride: ["c", "b", "a"] }]).map((e) => e.name)).toEqual(["c", "b", "a"].map((id) => cat.athletes[id].name));
    expect(certificateEntries([{ ...rr, placesOverride: ["c", "b", "a"], matches: rr.matches.map((m) => ({ ...m, status: "PENDING" })) }])).toEqual([]);
  });
  it("orders by mat, retaining category order and placing unassigned mats last", () => {
    const categories = [3, null, 1, 1, 2].map((mat, i) => ({ ...cat, mat, label: String(i) }));
    expect(certificateEntries(categories).filter((e) => e.place === 1).map((e) => e.category)).toEqual(["2", "3", "4", "0", "1"]);
    expect(categories[0].mat).toBe(3);
  });
  it("rejects missing athlete data instead of printing a false blank winner", () => {
    expect(() => certificateEntries([{ ...cat, athletes: {} }])).toThrow("Missing certificate athlete");
  });
});

describe("certificate PDF", () => {
  it("embeds Cyrillic fonts and emits four printable A4 landscape pages", async () => {
    const bytes = await generateCertificates(fixtureEvent, certificateEntries([cat]));
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(4);
    for (const page of doc.getPages()) {
      expect(page.getSize()).toEqual({ width: LAYOUT.width, height: LAYOUT.height });
      const fonts = page.node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
      expect(new Set(fonts.values().map((ref) => ref.toString())).size).toBe(2);
      for (const key of fonts.keys()) {
        expect(fonts.lookup(key, PDFDict).has(PDFName.of("ToUnicode"))).toBe(true);
      }
    }
  });
  it("prints a single blank and rejects an empty document", async () => {
    const doc = await PDFDocument.load(await generateCertificates(fixtureEvent, [{ place: 3, name: "", club: "", category: "" }]));
    expect(doc.getPageCount()).toBe(1);
    await expect(generateCertificates(fixtureEvent, [])).rejects.toThrow("No certificate pages");
  });
  it("fits long Cyrillic names and category titles using real embedded font metrics", async () => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    for (const file of ["RussoOne-Regular.ttf", "Lato-Regular.ttf"]) {
      const font = await doc.embedFont(await readFile(`public/fonts/certificates/${file}`));
      for (const text of [cat.athletes.a.name.repeat(3), cat.label.repeat(3)]) {
        const result = fitText(text, font, LAYOUT.textWidth, 32);
        expect(result.text).toBe(text);
        expect(result.size).toBeLessThan(32);
        expect(result.width).toBeLessThanOrEqual(LAYOUT.textWidth + 0.001);
        for (const char of text) expect(font.getCharacterSet()).toContain(char.codePointAt(0));
      }
      expect(fitText("Иван", font, 720, 32).size).toBe(32);
      expect(fitText("", font, 720, 32).width).toBe(0);
      expect(fitText(" Иван\n Иванов ", font, 720, 32).text).toBe("Иван Иванов");
      expect(() => fitText("Иван", font, 0, 32)).toThrow();
    }
  });
});

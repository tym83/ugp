import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { fixtureCategory, fixtureEvent } from "../../../lib/certificates/fixtures";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), event: vi.fn(), category: vi.fn(), snapshot: vi.fn(), pdf: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireEventRole: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  event: { findFirst: mocks.event, findUniqueOrThrow: mocks.event },
  category: { findFirst: mocks.category },
} }));
vi.mock("@/lib/domain/snapshot", () => ({ buildEventSnapshot: mocks.snapshot, categoryLabel: () => "Category" }));
vi.mock("@/lib/certificates/pdf", () => ({ generateCertificates: mocks.pdf }));
vi.mock("@/lib/certificates/entries", () => import("../../../lib/certificates/entries"));
vi.mock("@/lib/certificates/texts", () => import("../../../lib/certificates/texts"));
import { GET } from "./route";

const request = (query = "eventId=event") => GET(new NextRequest(`http://localhost/api/certificates?${query}`));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({});
  mocks.event.mockResolvedValue({ ...fixtureEvent, id: "event", city: "City" });
  mocks.category.mockResolvedValue({ id: "category" });
  mocks.snapshot.mockResolvedValue({ categories: [fixtureCategory] });
  mocks.pdf.mockResolvedValue(new TextEncoder().encode("%PDF-test"));
});

it("requires an event organizer before reading placements or generating a PDF", async () => {
  mocks.auth.mockRejectedValue(new Error("forbidden"));
  expect((await request()).status).toBe(403);
  expect(mocks.auth).toHaveBeenCalledWith("event", "ORGANIZER", "ADMIN");
  expect(mocks.snapshot).not.toHaveBeenCalled();
  expect(mocks.pdf).not.toHaveBeenCalled();
});
it("rejects missing and unknown events", async () => {
  expect((await request("")).status).toBe(400);
  mocks.event.mockResolvedValue(null);
  expect((await request()).status).toBe(404);
  expect(mocks.pdf).not.toHaveBeenCalled();
});
it("scopes categories to the authorized event and excludes merged categories", async () => {
  mocks.category.mockResolvedValue(null);
  expect((await request("eventId=event&categoryId=foreign")).status).toBe(404);
  expect(mocks.category).toHaveBeenCalledWith({ where: { id: "foreign", eventId: "event", mergedIntoId: null } });
  expect(mocks.snapshot).not.toHaveBeenCalled();
});
it("returns an attachment with private no-store caching and all winners", async () => {
  const response = await request();
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("application/pdf");
  expect(response.headers.get("Content-Disposition")).toContain("attachment");
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(mocks.pdf.mock.calls[0][1]).toHaveLength(4);
});
it("requests only the selected category snapshot", async () => {
  expect((await request("eventId=event&categoryId=category")).status).toBe(200);
  expect(mocks.snapshot).toHaveBeenCalledWith("event", { categoryId: "category" });
});
it("returns an actionable error if no places are resolved", async () => {
  mocks.snapshot.mockResolvedValue({ categories: [] });
  expect((await request()).status).toBe(409);
  expect(mocks.pdf).not.toHaveBeenCalled();
});
it.each([1, 2, 3])("prints one blank for place %s without requiring results", async (place) => {
  expect((await request(`eventId=event&categoryId=category&blank=1&place=${place}`)).status).toBe(200);
  expect(mocks.snapshot).not.toHaveBeenCalled();
  expect(mocks.pdf.mock.calls[0][1]).toEqual([{ place, name: "", club: "", category: "Category" }]);
});
it("rejects invalid blank places", async () => {
  expect((await request("eventId=event&blank=1&place=4")).status).toBe(400);
  expect(mocks.pdf).not.toHaveBeenCalled();
});

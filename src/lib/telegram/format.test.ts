import { expect, it } from "vitest";
import { formatMessage } from "./format";
import { texts } from "./texts";
const base = { athlete: "Athlete", category: "Category", mat: 2, opponent: "Opponent", club: "Club" };
it("formats every notification with category, mat, opponent and club", () => {
  for (const kind of ["READY", "CALLED", "RESULT", "PLACE"] as const) {
    const message = formatMessage({ ...base, kind, won: true, place: 2 });
    for (const value of ["Athlete", "Category", "2", "Opponent", "Club"]) expect(message).toContain(value);
  }
});
it("formats win/loss, next bout, final place and unknown mat", () => {
  expect(formatMessage({ ...base, kind: "RESULT", won: true, next: { mat: 3, opponent: "Next" } })).toContain(texts.next(3, "Next"));
  expect(formatMessage({ ...base, kind: "RESULT", won: false })).toContain(texts.loss);
  expect(formatMessage({ ...base, mat: null, kind: "READY" })).toContain(texts.unknown);
  expect(formatMessage({ ...base, kind: "PLACE", place: 1 })).toContain(texts.place(1));
});

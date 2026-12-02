import { describe, expect, it } from "vitest";
import { finalPlaces, queueFor, selectNotices, type Bout } from "./selection";
const bout = (id: string, position: number, patch: Partial<Bout> = {}): Bout => ({ id, categoryId: "cat", status: "PENDING", matNumber: 1, orderOnMat: null, roundNumber: 1, positionInRound: position, isBronzeMatch: false, slotAAthleteId: `${id}a`, slotBAthleteId: `${id}b`, winnerAthleteId: null, ...patch });
describe("notification selection", () => {
  it("selects the second pending pair, excluding running, BYE, unresolved, completed and other mats/categories", () => {
    const anchor = bout("running", 1, { status: "RUNNING" });
    const matches = [anchor, bout("next", 2), bout("ready", 3), bout("bye", 0, { slotBAthleteId: null }), bout("done", 0, { status: "COMPLETED" }), bout("other", 0, { matNumber: 2 }), bout("foreign", 0, { categoryId: "foreign" })];
    expect(selectNotices(matches, anchor, "call")).toEqual([
      { matchId: "running", kind: "CALLED", athleteIds: ["runninga", "runningb"] },
      { matchId: "ready", kind: "READY", athleteIds: ["readya", "readyb"] },
    ]);
  });
  it("uses explicit mat order across categories only when available", () => {
    const anchor = bout("running", 1, { status: "RUNNING", orderOnMat: 1 });
    const matches = [bout("later", 1, { orderOnMat: 3, categoryId: "other" }), bout("first", 9, { orderOnMat: 2 }), bout("unordered", 0)];
    expect(queueFor(matches, anchor).map(m => m.id)).toEqual(["first", "later"]);
    expect(queueFor(matches, { ...anchor, matNumber: null })).toEqual([]);
  });
  it("notifies both result subscribers, never emits a call for a completed match or a result for a BYE", () => {
    const done = bout("done", 1, { status: "COMPLETED", winnerAthleteId: "donea" });
    expect(selectNotices([done], done, "result")[0].athleteIds).toEqual(["donea", "doneb"]);
    expect(selectNotices([done], done, "call")).toEqual([]);
    expect(selectNotices([], { ...done, slotBAthleteId: null }, "result")).toEqual([]);
  });
  it("waits for bronze completion before final placements", () => {
    const final = { ...bout("final", 1, { status: "COMPLETED", winnerAthleteId: "a" }), roundNumber: 2, slotAAthleteId: "a", slotBAthleteId: "b", loserAthleteId: "b", isRoundRobin: false };
    const bronze = { ...final, isBronzeMatch: true, status: "PENDING", winnerAthleteId: "c", loserAthleteId: "d" };
    const cat = { isAbsolute: false, bracketType: "SINGLE_ELIM" };
    expect(finalPlaces(cat, [final, bronze])).toBeNull();
    expect(finalPlaces(cat, [final, { ...bronze, status: "COMPLETED" }])).toEqual(new Map([["a", 1], ["b", 2], ["c", 3]]));
  });
  it("withholds tied round-robin standings until manual resolution", () => {
    const matches = [["a", "b"], ["b", "c"], ["c", "a"]].map(([a, b], i) => ({ ...bout(String(i), i), slotAAthleteId: a, slotBAthleteId: b, winnerAthleteId: a, loserAthleteId: b, isRoundRobin: true, status: "COMPLETED", winType: "POINTS" }));
    const cat = { isAbsolute: false, bracketType: "ROUND_ROBIN" };
    expect(finalPlaces(cat, matches)).toBeNull();
    expect(finalPlaces({ ...cat, placesOverride: JSON.stringify(["c", "b", "a"]) }, matches)).toEqual(new Map([["c", 1], ["b", 2], ["a", 3]]));
  });
});

import { describe, expect, it } from "vitest";
import { finalPlaces, selectNotices, type Bout } from "./selection";
const bout = (id: string, position: number, patch: Partial<Bout> = {}): Bout => ({ id, categoryId: "cat", status: "PENDING", matNumber: 1, orderOnMat: null, roundNumber: 1, positionInRound: position, isBronzeMatch: false, slotAAthleteId: `${id}a`, slotBAthleteId: `${id}b`, winnerAthleteId: null, ...patch });
describe("notification selection", () => {
  it("uses the exact second match supplied by the queue, without selecting another pair", () => {
    const second = bout("second", 2, { categoryId: "other" });
    expect(selectNotices(second, "second")).toEqual([{ matchId: "second", kind: "READY", athleteIds: ["seconda", "secondb"] }]);
    expect(selectNotices({ ...second, slotBAthleteId: null }, "second")).toEqual([]);
    expect(selectNotices({ ...second, status: "RUNNING" }, "second")).toEqual([]);
  });
  it("notifies both result subscribers, never emits a call for a completed match or a result for a BYE", () => {
    const done = bout("done", 1, { status: "COMPLETED", winnerAthleteId: "donea" });
    expect(selectNotices(done, "result")[0].athleteIds).toEqual(["donea", "doneb"]);
    expect(selectNotices(done, "called")).toEqual([]);
    expect(selectNotices({ ...done, slotBAthleteId: null }, "result")).toEqual([]);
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

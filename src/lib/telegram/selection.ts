import type { Match } from "@prisma/client";
import { placementsFromCategory, type PlacementCat, type PlacementMatch } from "../domain/placement";

export type Bout = Pick<Match, "id" | "categoryId" | "status" | "matNumber" | "orderOnMat" | "roundNumber" | "positionInRound" | "isBronzeMatch" | "slotAAthleteId" | "slotBAthleteId" | "winnerAthleteId">;
export const participants = (m: Bout): string[] => [m.slotAAthleteId, m.slotBAthleteId].filter((id): id is string => !!id);
export const playable = (m: Bout) => participants(m).length === 2 && !m.winnerAthleteId;
export type Notice = { matchId: string; kind: "READY" | "CALLED" | "RESULT"; athleteIds: string[] };
export function selectNotices(anchor: Bout, event: "called" | "second" | "result"): Notice[] {
  if (event === "called" && anchor.status === "RUNNING" && playable(anchor)) return [{ matchId: anchor.id, kind: "CALLED", athleteIds: participants(anchor) }];
  if (event === "second" && anchor.status === "PENDING" && playable(anchor)) return [{ matchId: anchor.id, kind: "READY", athleteIds: participants(anchor) }];
  if (event === "result" && anchor.status === "COMPLETED" && anchor.winnerAthleteId && participants(anchor).length === 2) return [{ matchId: anchor.id, kind: "RESULT", athleteIds: participants(anchor) }];
  return [];
}

export function finalPlaces(cat: PlacementCat, matches: PlacementMatch[]): Map<string, number> | null {
  if (!matches.length || matches.some(m => m.status !== "COMPLETED")) return null;
  const places = placementsFromCategory(cat, matches, id => ({ clubId: id, clubName: id }));
  // Round-robin ties must be resolved by the existing manual places workflow.
  if (cat.bracketType === "ROUND_ROBIN" && places.length < new Set(matches.flatMap(m => [m.slotAAthleteId, m.slotBAthleteId]).filter(Boolean)).size) return null;
  return new Map(places.map(p => [p.clubId, p.place]));
}

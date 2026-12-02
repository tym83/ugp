import type { Match } from "@prisma/client";
import { placementsFromCategory, type PlacementCat, type PlacementMatch } from "../domain/placement";

export type Bout = Pick<Match, "id" | "categoryId" | "status" | "matNumber" | "orderOnMat" | "roundNumber" | "positionInRound" | "isBronzeMatch" | "slotAAthleteId" | "slotBAthleteId" | "winnerAthleteId">;
export const participants = (m: Bout): string[] => [m.slotAAthleteId, m.slotBAthleteId].filter((id): id is string => !!id);
export const playable = (m: Bout) => participants(m).length === 2 && !m.winnerAthleteId;
export function queueFor(matches: Bout[], anchor: Bout): Bout[] {
  if (anchor.matNumber == null) return [];
  const explicit = anchor.orderOnMat != null;
  return matches.filter(m => m.matNumber === anchor.matNumber && m.status === "PENDING" && playable(m) &&
    (explicit ? m.orderOnMat != null : m.categoryId === anchor.categoryId))
    .sort((a, b) => (explicit ? a.orderOnMat! - b.orderOnMat! :
      Number(a.isBronzeMatch) - Number(b.isBronzeMatch) || a.roundNumber - b.roundNumber || a.positionInRound - b.positionInRound) || a.id.localeCompare(b.id));
}
export type Notice = { matchId: string; kind: "READY" | "CALLED" | "RESULT"; athleteIds: string[] };
export function selectNotices(matches: Bout[], anchor: Bout, event: "call" | "result" | "queue"): Notice[] {
  const out: Notice[] = [];
  if (event === "call" && anchor.status === "RUNNING" && playable(anchor)) out.push({ matchId: anchor.id, kind: "CALLED", athleteIds: participants(anchor) });
  if (event === "result" && anchor.status === "COMPLETED" && anchor.winnerAthleteId && participants(anchor).length === 2) out.push({ matchId: anchor.id, kind: "RESULT", athleteIds: participants(anchor) });
  const second = queueFor(matches, anchor)[1];
  if (second) out.push({ matchId: second.id, kind: "READY", athleteIds: participants(second) });
  return out;
}

export function finalPlaces(cat: PlacementCat, matches: PlacementMatch[]): Map<string, number> | null {
  if (!matches.length || matches.some(m => m.status !== "COMPLETED")) return null;
  const places = placementsFromCategory(cat, matches, id => ({ clubId: id, clubName: id }));
  // Round-robin ties must be resolved by the existing manual places workflow.
  if (cat.bracketType === "ROUND_ROBIN" && places.length < new Set(matches.flatMap(m => [m.slotAAthleteId, m.slotBAthleteId]).filter(Boolean)).size) return null;
  return new Map(places.map(p => [p.clubId, p.place]));
}

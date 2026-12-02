import { seedingTexts } from "../seeding/texts";
import { describe, expect, it } from "vitest";
import { dominantClubs, generateRoundRobin, generateSingleElim, seedPositions, type Participant } from "./bracket";

function rng(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const meeting = (a: number, b: number) => Math.floor(Math.log2(a ^ b)) + 1;

describe("club seeding", () => {
  it("maximizes the earliest meeting round for each club across random categories", () => {
    const random = rng(42);
    for (let trial = 0; trial < 1000; trial++) {
      const n = 2 + Math.floor(random() * 63);
      const clubs = 1 + Math.floor(random() * n);
      const parts = Array.from({ length: n }, (_, i) => ({ id: String(i), clubId: String(Math.floor(random() * clubs)) }));
      const b = generateSingleElim(parts, { rng: random });
      expect(b.seededOrder.filter(Boolean).sort()).toEqual(parts.map(p => p.id).sort());
      for (let i = 0; i < b.size; i += 2) expect(b.seededOrder[i] || b.seededOrder[i + 1]).toBeTruthy();
      for (const club of new Set(parts.map(p => p.clubId))) {
        const indices = parts.filter(p => p.clubId === club).map(p => b.seededOrder.indexOf(p.id));
        if (indices.length < 2) continue;
        const earliest = Math.min(...indices.flatMap((a, i) => indices.slice(i + 1).map(c => meeting(a, c))));
        // Pigeonhole bound: at most one member per subtree before this round.
        expect(earliest).toBe(Math.log2(b.size) - Math.ceil(Math.log2(indices.length)) + 1);
      }
    }
  });

  it("keeps sparse explicit seeds fixed even when their clubs conflict", () => {
    const parts: Participant[] = Array.from({ length: 11 }, (_, i) => ({ id: String(i), clubId: String(i % 3) }));
    parts[0].seed = 2; parts[1].seed = 7; parts[2].seed = 1;
    const b = generateSingleElim(parts, { rng: rng(5) });
    for (const p of parts.filter(p => p.seed)) expect(b.seededOrder[seedPositions(b.size).indexOf(p.seed!)]).toBe(p.id);
    expect(b.seededOrder[seedPositions(b.size).indexOf(1) ^ 1]).toBe("");
    expect(b.seededOrder[seedPositions(b.size).indexOf(2) ^ 1]).toBe("");
  });

  it("preserves random sparse seeds and exactly one athlete per occupied slot across draw sizes", () => {
    const random = rng(77);
    for (let n = 2; n < 65; n++) {
      const parts: Participant[] = Array.from({ length: n }, (_, i) => ({ id: String(i), clubId: String(i % 5) }));
      const size = 2 ** Math.ceil(Math.log2(n));
      const available = Array.from({ length: size }, (_, i) => i + 1);
      for (const p of parts) if (random() < 0.4) p.seed = available.splice(Math.floor(random() * available.length), 1)[0];
      const fixed = new Set(parts.filter(p => p.seed).map(p => seedPositions(size).indexOf(p.seed!)));
      const emptyPairs = Array.from({ length: size / 2 }, (_, i) => i * 2).filter(i => !fixed.has(i) && !fixed.has(i + 1)).length;
      if (parts.filter(p => !p.seed).length < emptyPairs) {
        expect(() => generateSingleElim(parts, { rng: random })).toThrow(seedingTexts.incompatibleSeeds);
        continue;
      }
      const bracket = generateSingleElim(parts, { rng: random });
      expect(bracket.seededOrder.filter(Boolean).sort()).toEqual(parts.map(p => p.id).sort());
      for (let i = 0; i < size; i += 2) expect(bracket.seededOrder[i] || bracket.seededOrder[i + 1]).toBeTruthy();
      for (const p of parts.filter(p => p.seed)) expect(bracket.seededOrder[seedPositions(size).indexOf(p.seed!)]).toBe(p.id);
    }
  });

  it("is reproducible, shuffles unseeded entries, and does not mutate input", () => {
    const parts = Array.from({ length: 16 }, (_, i) => ({ id: String(i) }));
    const copy = structuredClone(parts);
    expect(generateSingleElim(parts, { rng: rng(10) })).toEqual(generateSingleElim(parts, { rng: rng(10) }));
    expect(generateSingleElim(parts, { rng: rng(10) }).seededOrder).not.toEqual(generateSingleElim(parts, { rng: rng(20) }).seededOrder);
    expect(parts).toEqual(copy);
  });

  it("rejects ambiguous or invalid seeds", () => {
    for (const seed of [0, -1, 1.5, 5]) expect(() => generateSingleElim([{ id: "a", seed }, { id: "b" }])).toThrow(seedingTexts.invalidSeed);
    expect(() => generateSingleElim([{ id: "a", seed: 1 }, { id: "b", seed: 1 }])).toThrow(seedingTexts.duplicateSeed);
  });

  it("handles empty, singleton and unknown clubs", () => {
    expect(generateSingleElim([]).matches).toEqual([]);
    expect(generateSingleElim([{ id: "a" }]).seededOrder).toEqual(["a"]);
    expect(dominantClubs([{ id: "a" }, { id: "b" }])).toEqual([]);
    expect(dominantClubs([{ id: "a", clubId: "x" }, { id: "b", clubId: "x" }, { id: "c" }])).toEqual(["x"]);
  });

  it("puts disjoint teammate pairs in the first RR round, preserving all pairs and round validity", () => {
    for (let n = 2; n <= 12; n++) {
      const parts = Array.from({ length: n }, (_, i) => ({ id: String(i), clubId: String(Math.floor(i / 2)) }));
      const b = generateRoundRobin(parts);
      expect(b.matches.length).toBe(n * (n - 1) / 2);
      expect(new Set(b.matches.map(m => [m.aId, m.bId].sort().join(":"))).size).toBe(b.matches.length);
      for (let i = 0; i + 1 < n; i += 2) expect(b.matches.some(m => m.round === 1 && [m.aId, m.bId].includes(String(i)) && [m.aId, m.bId].includes(String(i + 1)))).toBe(true);
      for (const round of new Set(b.matches.map(m => m.round))) {
        const ids = b.matches.filter(m => m.round === round).flatMap(m => [m.aId, m.bId]);
        expect(new Set(ids).size).toBe(ids.length);
      }
    }
  });
});

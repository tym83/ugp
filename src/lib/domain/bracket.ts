import { seedingTexts } from "../seeding/texts";

// Генерация турнирных сеток: single-elimination (+ матч за 3-е место), round-robin.
// Чистые функции над абстрактными участниками — покрыто юнит-тестами.
// Слой API превращает MatchSpec[] в строки БД (Match), связывая slot*FromMatchId.

export type Participant = { id: string; clubId?: string | null; seed?: number };

export type SlotRef = { round: number; pos: number; winner: boolean }; // winner=false → проигравший (для бронзы)

export type MatchSpec = {
  round: number; // 1 = первый круг плей-офф; для RR — номер тура
  pos: number; // позиция в раунде (0-based)
  aId?: string | null; // участник напрямую (null = BYE)
  bId?: string | null;
  aFrom?: SlotRef; // либо ссылка на исход другого матча
  bFrom?: SlotRef;
  isBronze?: boolean;
  isRoundRobin?: boolean;
};

export type Bracket = {
  type: "SINGLE_ELIM" | "ROUND_ROBIN";
  size: number; // размер сетки (степень двойки для elim)
  matches: MatchSpec[];
  seededOrder: string[]; // порядок посева (id участников), byes = ""
};

/** Ближайшая степень двойки >= n */
export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Стандартный порядок посева для позиций сетки: раздвигает топ-сидов по разным половинам.
 * Возвращает массив seed-номеров (1-based) в порядке позиций сетки. */
export function seedPositions(size: number): number[] {
  const rounds = Math.log2(size);
  let pols: number[] = [1, 2];
  for (let r = 1; r < rounds; r++) {
    const next: number[] = [];
    const sum = pols.length * 2 + 1;
    for (const p of pols) {
      next.push(p);
      next.push(sum - p);
    }
    pols = next;
  }
  return pols;
}

/** Recursively balance each club across halves, quarters and smaller subtrees.
 * Fixed seeds and BYEs are immutable constraints. Unseeded ties retain shuffled order. */
export function separateClubs(seeded: (Participant | null)[]): (Participant | null)[] {
  const result = seeded.slice();
  const fixed = new Map<string, number>();
  seeded.forEach((p, i) => { if (p?.seed !== undefined) fixed.set(p.id, i); });
  function split(people: Participant[], start: number, width: number) {
    if (width === 1) { if (people.length) result[start] = people[0]; return; }
    const mid = start + width / 2;
    const capacity = seeded.slice(start, mid).filter(Boolean).length;
    const groups = new Map<string, Participant[]>();
    for (const p of people) {
      const key = p.clubId ? `club:${p.clubId}` : `athlete:${p.id}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    const buckets = [...groups.values()].map(group => {
      const left = group.filter(p => fixed.has(p.id) && fixed.get(p.id)! < mid);
      const right = group.filter(p => fixed.has(p.id) && fixed.get(p.id)! >= mid);
      const free = group.filter(p => !fixed.has(p.id));
      return { group, left, right, free, count: left.length };
    });
    let remaining = capacity - buckets.reduce((sum, b) => sum + b.count, 0);
    while (remaining-- > 0) {
      const candidate = buckets.filter(b => b.count < b.group.length - b.right.length)
        .sort((a, b) => (2 * a.count - a.group.length) - (2 * b.count - b.group.length))[0];
      candidate.count++;
    }
    const left: Participant[] = [], right: Participant[] = [];
    for (const b of buckets) {
      const take = b.count - b.left.length;
      left.push(...b.left, ...b.free.slice(0, take));
      right.push(...b.right, ...b.free.slice(take));
    }
    split(left, start, width / 2);
    split(right, mid, width / 2);
  }
  if (seeded.length > 1) split(seeded.filter((p): p is Participant => !!p), 0, seeded.length);
  return result;
}

export function dominantClubs(participants: Participant[]): string[] {
  const counts = new Map<string, number>();
  for (const p of participants) if (p.clubId) counts.set(p.clubId, (counts.get(p.clubId) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > participants.length / 2 && count > 1).map(([id]) => id);
}

export type SeedingOptions = {
  bronzeMode?: "SINGLE_MATCH_3RD" | "TWO_BRONZE" | "NONE";
  separateClubs?: boolean;
  rng?: () => number;
};

function seedSlots(participants: Participant[], size: number, rng: () => number): (Participant | null)[] {
  const positions = seedPositions(size);
  const slots: (Participant | null)[] = Array(size).fill(null);
  const unseeded = participants.filter(p => p.seed === undefined);
  for (let i = unseeded.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [unseeded[i], unseeded[j]] = [unseeded[j], unseeded[i]];
  }
  for (const p of participants.filter(p => p.seed !== undefined)) {
    if (!Number.isInteger(p.seed) || p.seed! < 1 || p.seed! > size) throw new Error(seedingTexts.invalidSeed);
    const index = positions.indexOf(p.seed!);
    if (slots[index]) throw new Error(seedingTexts.duplicateSeed);
    slots[index] = p;
  }
  const emptyPairs = Array.from({ length: size / 2 }, (_, i) => i * 2).filter(i => !slots[i] && !slots[i + 1]).length;
  if (unseeded.length < emptyPairs) throw new Error(seedingTexts.incompatibleSeeds);
  const byes = new Set<number>();
  const candidates = [...participants.filter(p => p.seed !== undefined).sort((a, b) => a.seed! - b.seed!)
    .map(p => positions.indexOf(p.seed!) ^ 1), ...positions.map((_, i) => positions.indexOf(i + 1) ^ 1)];
  for (const index of candidates) {
    if (byes.size === size - participants.length) break;
    if (!slots[index] && !byes.has(index ^ 1)) byes.add(index);
  }
  for (const seed of positions.map((_, i) => i + 1)) {
    const index = positions.indexOf(seed);
    if (!slots[index] && !byes.has(index)) slots[index] = unseeded.shift()!;
  }
  return slots;
}

/** Генерация single-elimination с BYE и (опц.) матчем за 3-е место. */
export function generateSingleElim(
  participants: Participant[],
  opts: SeedingOptions = {}
): Bracket {
  const bronzeMode = opts.bronzeMode ?? "SINGLE_MATCH_3RD";
  const n = participants.length;
  if (n < 2) {
    // вырожденный случай — 0/1 участник: сеток нет (1 → золото без боя обрабатывает вызывающий)
    return { type: "SINGLE_ELIM", size: nextPow2(Math.max(n, 1)), matches: [], seededOrder: participants.map((p) => p.id) };
  }
  const size = nextPow2(n);
  let slots = seedSlots(participants, size, opts.rng ?? Math.random);

  if (opts.separateClubs !== false) slots = separateClubs(slots);

  const matches: MatchSpec[] = [];
  const rounds = Math.log2(size);

  // Круг 1
  let round = 1;
  for (let pos = 0; pos < size / 2; pos++) {
    const a = slots[pos * 2];
    const b = slots[pos * 2 + 1];
    matches.push({ round, pos, aId: a ? a.id : null, bId: b ? b.id : null });
  }
  // Последующие круги — ссылки на победителей
  let prevRoundMatches = size / 2;
  for (round = 2; round <= rounds; round++) {
    const cnt = prevRoundMatches / 2;
    for (let pos = 0; pos < cnt; pos++) {
      matches.push({
        round,
        pos,
        aFrom: { round: round - 1, pos: pos * 2, winner: true },
        bFrom: { round: round - 1, pos: pos * 2 + 1, winner: true },
      });
    }
    prevRoundMatches = cnt;
  }

  // Матч за 3-е место: проигравшие полуфиналов (предпоследний круг, 2 матча).
  // На троих полуфинал один (второй — проход), 3-е место — проигравший полуфинала без боя.
  if (bronzeMode === "SINGLE_MATCH_3RD" && rounds >= 2 && n >= 4) {
    const semiRound = rounds - 1;
    // полуфиналов должно быть ровно 2
    const semis = matches.filter((m) => m.round === semiRound);
    if (semis.length === 2) {
      matches.push({
        round: rounds, // тот же круг, что финал, но отдельный матч
        pos: 1, // финал pos 0, бронза pos 1
        isBronze: true,
        aFrom: { round: semiRound, pos: 0, winner: false },
        bFrom: { round: semiRound, pos: 1, winner: false },
      });
    }
  }

  return { type: "SINGLE_ELIM", size, matches, seededOrder: slots.map((s) => (s ? s.id : "")) };
}

/** Круговая система (round-robin) — все пары, метод круга по турам. */
export function generateRoundRobin(participants: Participant[]): Bracket {
  const ids = participants.map((p) => p.id);
  const pairs: string[][] = [];
  const remaining = participants.slice();
  for (let i = 0; i < remaining.length; i++) {
    const p = remaining[i];
    const j = remaining.findIndex((q, j) => j > i && !!p.clubId && p.clubId === q.clubId);
    if (j >= 0) { pairs.push([p.id, remaining[j].id]); remaining.splice(j, 1); remaining.splice(i--, 1); }
  }
  const arr = ids.slice();
  if (pairs.length) {
    const size = ids.length + ids.length % 2;
    const circle = Array<string>(size).fill("__BYE__");
    pairs.forEach(([a, b], i) => { circle[i] = a; circle[size - 1 - i] = b; });
    let cursor = pairs.length;
    for (const p of remaining) circle[cursor++] = p.id;
    arr.splice(0, arr.length, ...circle);
  }
  const bye = arr.length % 2 !== 0;
  if (bye) arr.push("__BYE__");
  const nn = arr.length;
  const rounds = nn - 1;
  const half = nn / 2;
  const matches: MatchSpec[] = [];
  const rot = arr.slice();
  for (let r = 0; r < rounds; r++) {
    let posInRound = 0;
    for (let i = 0; i < half; i++) {
      const a = rot[i];
      const b = rot[nn - 1 - i];
      if (a !== "__BYE__" && b !== "__BYE__") {
        matches.push({ round: r + 1, pos: posInRound++, aId: a, bId: b, isRoundRobin: true });
      }
    }
    // ротация (первый фиксирован)
    const fixed = rot[0];
    const rest = rot.slice(1);
    rest.unshift(rest.pop() as string);
    rot.splice(0, rot.length, fixed, ...rest);
  }
  return { type: "ROUND_ROBIN", size: ids.length, matches, seededOrder: ids };
}

export function generateBracket(
  participants: Participant[],
  type: "SINGLE_ELIM" | "ROUND_ROBIN",
  opts?: SeedingOptions
): Bracket {
  return type === "ROUND_ROBIN" ? generateRoundRobin(participants) : generateSingleElim(participants, opts);
}

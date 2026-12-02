import type { SnapCategory, SnapMatch } from "../domain/offlineBracket";

export function fixtureMatch(a: string, b: string, winner = a, round = 1): SnapMatch {
  return {
    id: `${a}-${b}`, round, pos: 1, bronze: false, rr: false, mat: 1,
    status: "COMPLETED", a, b, aFrom: null, bFrom: null, aWinner: true, bWinner: true,
    winner, loser: winner === a ? b : a, winType: "POINTS",
  };
}

export const fixtureCategory: SnapCategory = {
  id: "fixture", label: "Юниоры 16–17 лет · Начинающие · муж · ноу-ги · до 77 кг",
  mat: 1, bracketType: "SINGLE_ELIM",
  athletes: {
    a: { name: "Александр Константинович Рождественский-Воскресенский", club: "Спортивный клуб «Подземка»" },
    b: { name: "Михаил Петров", club: "Клуб борьбы" },
    c: { name: "Сергей Иванов", club: null },
    d: { name: "Дмитрий Смирнов", club: "Грэпплинг" },
  },
  matches: [fixtureMatch("a", "c"), fixtureMatch("b", "d"), fixtureMatch("a", "b", "a", 2)],
};

export const fixtureEvent = {
  name: "UNDERGROUND GRAPPLING — Тестовый турнир",
  date: new Date("2026-11-22T00:00:00Z"),
  venue: "Челябинск · Спортивный комплекс (образец)",
};

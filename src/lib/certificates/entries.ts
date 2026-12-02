import { placesOf, type SnapCategory } from "../domain/offlineBracket";

export type CertificateEntry = {
  place: 1 | 2 | 3;
  name: string;
  club: string;
  category: string;
};

/** Snapshot categories arrive in category order; stable sort groups them by mat. */
export function certificateEntries(categories: SnapCategory[]): CertificateEntry[] {
  return [...categories]
    .sort((a, b) => (a.mat ?? Number.MAX_SAFE_INTEGER) - (b.mat ?? Number.MAX_SAFE_INTEGER))
    .flatMap((category) => {
      const places = placesOf(category);
      const podium: [string | null, 1 | 2 | 3][] = [
        [places.first, 1], [places.second, 2], ...places.third.map((id): [string, 3] => [id, 3]),
      ];
      return podium.flatMap(([id, place]) => {
        if (!id) return [];
        const athlete = category.athletes[id];
        if (!athlete) throw new Error(`Missing certificate athlete: ${id}`);
        return [{ place, name: athlete.name, club: athlete.club ?? "", category: category.label }];
      });
    });
}

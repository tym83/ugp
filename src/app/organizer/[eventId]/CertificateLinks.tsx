import { certificateTexts as t } from "@/lib/certificates/texts";

export default function CertificateLinks({ eventId, categoryId }: { eventId: string; categoryId?: string }) {
  const query = new URLSearchParams({ eventId, ...(categoryId ? { categoryId } : {}) });
  const href = `/api/certificates?${query}`;
  return (
    <span className="inline-flex flex-wrap items-center gap-2" title={t.source}>
      <a href={href} className="oc-btn">{categoryId ? t.categoryPdf : t.eventPdf}</a>
      <details className="relative">
        <summary className="oc-btn cursor-pointer">{t.blankPdf}</summary>
        <span className="flex gap-2 p-2">
          {([1, 2, 3] as const).map((place) => (
            <a key={place} href={`${href}&blank=1&place=${place}`} className="oc-btn" aria-label={`${t.blankPdf}: ${place} ${t.place.toLowerCase()}`}>
              {place}
            </a>
          ))}
        </span>
      </details>
    </span>
  );
}

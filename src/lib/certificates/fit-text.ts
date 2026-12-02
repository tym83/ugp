type MeasuringFont = { widthOfTextAtSize(text: string, size: number): number };

/** Normalize line breaks, then scale down without truncating names or category titles. */
export function fitText(text: string, font: MeasuringFont, maxWidth: number, preferredSize: number) {
  if (!(maxWidth > 0) || !(preferredSize > 0) || !Number.isFinite(maxWidth + preferredSize)) {
    throw new Error("Text bounds must be finite and positive");
  }
  const line = text.replace(/\s+/gu, " ").trim();
  const width = font.widthOfTextAtSize(line, preferredSize);
  const size = width > maxWidth ? preferredSize * maxWidth / width : preferredSize;
  return { text: line, size, width: font.widthOfTextAtSize(line, size) };
}

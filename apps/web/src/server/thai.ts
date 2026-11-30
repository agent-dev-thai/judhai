/**
 * Thai word tokens for keyword search. The index is tokenised by PyThaiNLP in
 * the Python ingestion; this uses the runtime's own dictionary segmenter, which
 * agrees on most common words but not all. Vector search does not depend on it.
 */
const segmenter = new Intl.Segmenter("th", { granularity: "word" });

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const part of segmenter.segment(text)) {
    const token = part.segment.trim();
    if (part.isWordLike && token) {
      tokens.push(token);
    }
  }
  return tokens;
}

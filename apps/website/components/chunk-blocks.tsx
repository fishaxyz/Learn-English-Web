/** A chunk of a sentence (code points from the sentence's start), its part, and its translation (ADR 0021). */
export type Chunk = { start: number; end: number; role: "S" | "V" | "O" | "C" | "A"; text: string };
/**
 * Each language's chunk translations, by sentence (`blockId:start`). Chunk cards show them (ADR 0023); the
 * "Chunk by chunk" display mode that laid them out under the text was removed on 2026-12-05.
 */
export type ChunkTranslations = Record<string, Record<string, Chunk[]>>;

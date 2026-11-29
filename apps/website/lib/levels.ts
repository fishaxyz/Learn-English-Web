export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

/** Each level's pastel chip (background and ink), from easy (green) to hard (pink). */
export const LEVEL_TINT: Record<(typeof LEVELS)[number], string> = {
  A1: "bg-pastel-mint text-pastel-mint-ink",
  A2: "bg-pastel-sky text-pastel-sky-ink",
  B1: "bg-pastel-lilac text-pastel-lilac-ink",
  B2: "bg-pastel-butter text-pastel-butter-ink",
  C1: "bg-pastel-pink text-pastel-pink-ink",
  C2: "bg-accent text-on-accent",
};

/** Where a star's label sits relative to its dot. */
export type LabelSide = "right" | "left" | "above" | "below";

/** One star to label, in pixels. */
export interface LabelledStar {
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

/** A placed label: the text anchor point and its alignment. */
export interface PlacedLabel {
  readonly side: LabelSide;
  readonly x: number;
  readonly y: number;
  readonly anchor: "start" | "end" | "middle";
}

interface Box { left: number; top: number; right: number; bottom: number }

const sides: readonly LabelSide[] = ["right", "left", "above", "below"];
const GAP = 9;
const DOT = 6;

/** Rough text width: wide enough for the UI font without measuring the DOM. */
const textWidth = (text: string, fontSize: number) => text.length * fontSize * 0.6;

function place(star: LabelledStar, side: LabelSide, fontSize: number): { label: PlacedLabel; box: Box } {
  const width = textWidth(star.text, fontSize);
  const half = fontSize / 2;
  // Text baselines sit about a third of the font below the visual centre.
  const baseline = fontSize * 0.35;
  switch (side) {
    case "right":
      return { label: { side, x: star.x + GAP, y: star.y + baseline, anchor: "start" },
        box: { left: star.x + GAP, right: star.x + GAP + width, top: star.y - half, bottom: star.y + half } };
    case "left":
      return { label: { side, x: star.x - GAP, y: star.y + baseline, anchor: "end" },
        box: { left: star.x - GAP - width, right: star.x - GAP, top: star.y - half, bottom: star.y + half } };
    case "above":
      return { label: { side, x: star.x, y: star.y - GAP, anchor: "middle" },
        box: { left: star.x - width / 2, right: star.x + width / 2, top: star.y - GAP - fontSize, bottom: star.y - GAP } };
    case "below":
      return { label: { side, x: star.x, y: star.y + GAP + fontSize, anchor: "middle" },
        box: { left: star.x - width / 2, right: star.x + width / 2, top: star.y + GAP, bottom: star.y + GAP + fontSize } };
  }
}

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * Place each star's label on the first side (right, left, above, below) that
 * stays inside the map and clear of other dots and labels; when none is clear,
 * take the side with the least overlap. Deterministic: same input, same layout.
 *
 * @param stars - Stars in pixels, in a stable order.
 * @param width - Map width in pixels.
 * @param height - Map height in pixels.
 * @param fontSize - Label font size in pixels.
 * @returns One placed label per star, in the input order.
 */
export function placeLabels(stars: readonly LabelledStar[], width: number, height: number, fontSize: number): PlacedLabel[] {
  const dots: Box[] = stars.map((star) => ({ left: star.x - DOT, right: star.x + DOT, top: star.y - DOT, bottom: star.y + DOT }));
  const placed: Box[] = [];
  return stars.map((star) => {
    let best: { label: PlacedLabel; box: Box; cost: number } | null = null;
    for (const side of sides) {
      const candidate = place(star, side, fontSize);
      const { box } = candidate;
      const outside = Math.max(0, -box.left) + Math.max(0, box.right - width) + Math.max(0, -box.top) + Math.max(0, box.bottom - height);
      const cost = outside * fontSize * 4 + [...dots, ...placed].reduce((sum, other) => sum + overlap(box, other), 0);
      if (!best || cost < best.cost) best = { ...candidate, cost };
      if (cost === 0) break;
    }
    placed.push(best!.box);
    return best!.label;
  });
}

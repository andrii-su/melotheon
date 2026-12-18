/**
 * Song form: sections and the tension/energy arc across them.
 *
 * Forms are built from four-bar phrases: an intro, then cycles of
 * build → drop → break (two or four bars, so the track keeps moving), ending
 * with a drop and an outro. Each section shapes
 * energy and tension bar by bar (builds ramp up, drops release, breaks rest).
 */
import type { Rng } from "./random";

/** Section kinds in a generated form. */
export const sectionKinds = ["intro", "build", "drop", "break", "outro"] as const;
/** One section kind. */
export type SectionKind = typeof sectionKinds[number];

/** A contiguous span of bars with one role in the form. */
export interface Section {
  readonly kind: SectionKind;
  readonly startBar: number;
  readonly bars: number;
}

/** Bars per phrase; sections are whole phrases where possible. */
export const PHRASE_BARS = 4;
/** Shortest and longest supported pieces, in bars. */
export const MIN_BARS = 4;
export const MAX_BARS = 256;

function pushSection(sections: Section[], kind: SectionKind, bars: number): void {
  const startBar = sections.reduce((sum, section) => sum + section.bars, 0);
  sections.push({ kind, startBar, bars });
}

/**
 * Generate a form covering exactly `totalBars` bars.
 *
 * @param rng - Varies drop and break lengths between seeds.
 * @param totalBars - Length in bars, clamped to [{@link MIN_BARS}, {@link MAX_BARS}].
 * @returns Contiguous sections from bar 0; the last section absorbs any
 *   remainder that is not a whole phrase.
 */
export function generateForm(rng: Rng, totalBars: number): Section[] {
  const bars = Math.min(MAX_BARS, Math.max(MIN_BARS, Math.floor(totalBars)));
  const phrases = Math.max(1, Math.floor(bars / PHRASE_BARS));
  const sections: Section[] = [];
  if (phrases <= 2) {
    pushSection(sections, "drop", phrases * PHRASE_BARS);
  } else {
    const edge = phrases >= 10 ? 2 : 1;
    pushSection(sections, "intro", edge * PHRASE_BARS);
    let remaining = phrases - 2 * edge;
    // Bars a short break leaves of its phrase; the next section starts earlier to use them.
    let carry = 0;
    while (remaining > 0) {
      const build = remaining >= 6 ? 2 : remaining >= 3 ? 1 : 0;
      if (build > 0) pushSection(sections, "build", build * PHRASE_BARS + carry);
      const drop = Math.min(remaining - build, rng.pick([3, 4]));
      pushSection(sections, "drop", drop * PHRASE_BARS + (build > 0 ? 0 : carry));
      carry = 0;
      remaining -= build + drop;
      if (remaining >= 5) {
        // A break takes one phrase of the budget but sounds for two or four bars.
        const pause = rng.pick([2, 4]);
        pushSection(sections, "break", pause);
        carry = PHRASE_BARS - pause;
        remaining -= 1;
      } else if (remaining > 0) {
        extendLast(sections, remaining * PHRASE_BARS);
        remaining = 0;
      }
    }
    pushSection(sections, "outro", edge * PHRASE_BARS);
  }
  extendLast(sections, bars - phrases * PHRASE_BARS);
  return sections;
}

function extendLast(sections: Section[], extra: number): void {
  if (extra <= 0) return;
  const last = sections[sections.length - 1];
  sections[sections.length - 1] = { ...last, bars: last.bars + extra };
}

/** Return the section containing `bar` (the last section for bars past the end). */
export function sectionAt(sections: readonly Section[], bar: number): Section {
  return sections.find((section) => bar < section.startBar + section.bars) ?? sections[sections.length - 1];
}

/** Energy and tension of one bar, both 0–1. */
export interface ArcPoint {
  readonly energy: number;
  readonly tension: number;
}

const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;

/**
 * Energy and tension at a bar within its section.
 *
 * Builds ramp both up, drops start at full energy with released tension,
 * breaks stay low with slowly rising tension, and outros fade out.
 *
 * @param section - The bar's section.
 * @param bar - Absolute bar index inside `section`.
 */
export function arcAt(section: Section, bar: number): ArcPoint {
  const progress = section.bars <= 1 ? 1 : (bar - section.startBar) / (section.bars - 1);
  switch (section.kind) {
    case "intro": return { energy: lerp(0.2, 0.35, progress), tension: 0.25 };
    case "build": return { energy: lerp(0.45, 0.85, progress), tension: lerp(0.35, 0.95, progress) };
    case "drop": return { energy: 0.9 + 0.1 * Math.sin(Math.PI * progress), tension: lerp(0.4, 0.6, progress) };
    case "break": return { energy: 0.3, tension: lerp(0.35, 0.55, progress) };
    case "outro": return { energy: lerp(0.35, 0.05, progress), tension: lerp(0.2, 0.1, progress) };
  }
}

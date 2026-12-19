/**
 * The text prompt for an AI render of a draft: its main genres, the mood its
 * emotion curve sets, and the tempo and key that emotion led to. ACE-Step
 * reads it as tags, so it is a comma-separated list of plain words.
 */
import type { MusicPlanV2 } from "./music-plan";
import { normalizeMix, styleProfiles, type StyleId } from "../engine/styles";

/** Genre words a music model knows better than the app's short labels. */
const genreWords: Partial<Record<StyleId, string>> = {
  lofi: "lo-fi hip hop",
  hiphop: "boom bap hip hop",
  metal: "heavy metal",
  thrash: "thrash metal",
  doom: "doom metal",
  cinematic: "cinematic orchestral",
};
/** A genre must fill at least this share of the piece to be named. */
const MIN_GENRE_SHARE = 0.15;
const MAX_GENRES = 3;

const genreWord = (id: StyleId) => genreWords[id] ?? styleProfiles[id].label.toLowerCase();

/** Main genres of the piece, heaviest first, from each bar's genre mix (or its dominant style in older plans). */
function genres(plan: MusicPlanV2): string[] {
  const totals = new Map<string, number>();
  const add = (word: string, weight: number) => totals.set(word, (totals.get(word) ?? 0) + weight);
  for (const bar of plan.timeline) {
    if (bar.mix) {
      for (const [id, weight] of normalizeMix(bar.mix)) add(genreWord(id), weight);
    } else {
      add(bar.style.toLowerCase(), 1);
    }
  }
  const total = [...totals.values()].reduce((sum, weight) => sum + weight, 0) || 1;
  return [...totals.entries()]
    .filter(([, weight]) => weight / total >= MIN_GENRE_SHARE)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_GENRES)
    .map(([word]) => word);
}

/** Mood words from the average valence, arousal and tension. */
function mood(plan: MusicPlanV2): string[] {
  const mean = (pick: (bar: MusicPlanV2["timeline"][number]) => number) =>
    plan.timeline.reduce((sum, bar) => sum + pick(bar), 0) / Math.max(1, plan.timeline.length);
  const valence = mean((bar) => bar.valence);
  const arousal = mean((bar) => bar.arousal);
  const tension = mean((bar) => bar.tension);
  const words: string[] = [];
  if (valence < 0.35) words.push("melancholic");
  else if (valence > 0.65) words.push("uplifting");
  else words.push("warm");
  if (arousal < 0.35) words.push("calm");
  else if (arousal > 0.6) words.push("energetic");
  if (tension > 0.6) words.push("tense");
  return words;
}

/**
 * Build the prompt for rendering `plan`, e.g.
 * "lo-fi hip hop, warm, calm, 82 BPM, D dorian, instrumental".
 */
export function renderPrompt(plan: MusicPlanV2): string {
  return [...genres(plan), ...mood(plan), `${Math.round(plan.bpm)} BPM`, plan.key, "instrumental"].join(", ");
}

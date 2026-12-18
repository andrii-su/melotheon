/**
 * Deterministic keyword parser: free text (English or Ukrainian) → MusicIntent.
 *
 * The parser looks for styles, emotions, modifiers (bright, sparse, slow…),
 * instruments, tempo, length and key. Words such as "then", "потім", "→" or
 * "from … to …" split the prompt into segments; each segment becomes a
 * keyframe, so "calm ambient, then energetic techno" produces both an emotion
 * journey and a style transition. Every recognised term is reported so the UI
 * can explain what it understood.
 */
import { z } from "zod";
import { CompositionRequestSchema } from "./arrange";
import {
  createJourney, emotionPresets, mixEmotion, neutralEmotion, shiftEmotion,
  type Emotion, type EmotionCurve, type EmotionPreset, type JourneyShape,
} from "./emotion";
import { MAX_BARS } from "./form";
import { blendStyles, styleProfiles, type Role, type StyleId, type StyleMix, type StyleTimeline } from "./styles";

/** What a prompt asks for: a composition request without seed and volume, which the app owns. */
export const MusicIntentSchema = CompositionRequestSchema.omit({ seed: true, volume: true });
/** A validated musical intent. */
export type MusicIntent = z.infer<typeof MusicIntentSchema>;

/** Category of a recognised prompt term. */
export type MatchCategory = "style" | "emotion" | "modifier" | "instrument" | "tempo" | "length" | "key" | "shape";

/** One recognised term and what it changed, for display. */
export interface PromptMatch {
  readonly term: string;
  readonly category: MatchCategory;
  readonly detail: string;
}

/** Parser output: the intent and the terms that produced it. */
export interface ParsedPrompt {
  readonly intent: MusicIntent;
  readonly matches: readonly PromptMatch[];
}

interface Lexeme<T> {
  /**
   * Lower-case word prefixes; entries with spaces match consecutive words, and
   * a trailing `$` requires the whole word to match.
   */
  readonly stems: readonly string[];
  readonly value: T;
}

const styleLexicon: readonly Lexeme<StyleId>[] = [
  { value: "dnb", stems: ["drum and bass", "drum & bass", "drum n bass", "dnb", "d&b", "jungle", "драм н бейс", "драм енд бейс", "драмбейс", "драменбейс", "днб", "джангл"] },
  { value: "ambient", stems: ["ambient", "амбієнт", "ембієнт", "drone", "дрон"] },
  { value: "lofi", stems: ["lofi", "lo fi", "chillhop", "лоуфай", "лофі", "лоу фай"] },
  { value: "house", stems: ["house", "хаус", "deep house", "дип"] },
  { value: "techno", stems: ["techno", "техно", "rave", "рейв", "industrial", "індастріал"] },
  { value: "synthwave", stems: ["synthwave", "synth wave", "retrowave", "outrun", "80s", "сінтвейв", "синтвейв", "ретровейв", "вісімдесят"] },
  { value: "jazz", stems: ["jazz", "джаз", "swing", "свінг", "bebop", "бібоп"] },
  { value: "thrash", stems: ["thrash metal", "speed metal", "thrash", "трешметал", "треш метал", "треш", "спід метал"] },
  { value: "doom", stems: ["doom metal", "doom", "sludge", "stoner", "дум метал", "думметал", "дум$", "сладж", "слаж", "стоунер"] },
  { value: "deathcore", stems: ["deathcore", "death core", "death metal", "дезкор", "деткор", "дез кор", "дез метал", "дет метал"] },
  { value: "hiphop", stems: ["hip hop", "hiphop", "boom bap", "boombap", "rap$", "хіп хоп", "хіпхоп", "бум беп", "бумбеп", "реп$", "репу$"] },
  { value: "trap", stems: ["trap$", "трап$", "трепу$", "треп$"] },
  { value: "drill", stems: ["drill", "дрил", "дріл"] },
  { value: "phonk", stems: ["phonk", "фонк"] },
  { value: "funk", stems: ["funk", "фанк", "disco$", "диско$", "дискотек"] },
  { value: "reggaeton", stems: ["reggaeton", "регетон", "реггетон", "реґетон", "dembow", "дембоу"] },
  { value: "pop", stems: ["pop$", "pop music", "поп$", "попса$", "попсу$", "попсов"] },
  { value: "metal", stems: ["heavy metal", "metal", "hard rock", "rock$", "хеві метал", "метал", "хард рок", "рок$"] },
  { value: "cinematic", stems: ["cinematic", "soundtrack", "score", "orchestral", "film", "кіно", "кінематограф", "саундтрек", "оркестр", "фільм"] },
];

const emotionLexicon: readonly Lexeme<EmotionPreset>[] = [
  { value: "calm", stems: ["calm", "relax", "peace", "quiet", "serene", "chill", "спокі", "розслаб", "тихи", "тиха", "тихо", "тихе", "умиротвор", "мирн"] },
  { value: "happy", stems: ["happy", "joy", "cheer", "uplift", "радіс", "весел", "щаслив", "життєрадіс"] },
  { value: "sad", stems: ["sad$", "sadness", "melanchol", "sorrow", "grief", "lonely", "сумн", "сумо", "смуток", "меланхол", "туж", "смут", "самотн"] },
  { value: "tense", stems: ["tense", "tension", "suspense", "anxious", "anxiety", "напруж", "тривож", "саспенс"] },
  { value: "angry", stems: ["angry", "anger", "aggress", "rage", "fury", "furious", "злий", "злість", "злост", "агрес", "лют"] },
  { value: "epic", stems: ["epic", "heroic", "majestic", "triumph", "епічн", "героїч", "величн", "тріумф"] },
  { value: "dreamy", stems: ["dream", "ethereal", "floating", "мрій", "сновид", "ефірн", "невагом"] },
  { value: "mysterious", stems: ["myster", "enigm", "eerie", "таємн", "загадк", "містич"] },
  { value: "energetic", stems: ["energ", "upbeat", "driving", "dance", "енерг", "драйв", "бадьор", "танц"] },
  { value: "romantic", stems: ["romant", "love$", "loving", "tender", "романт", "кохан", "любов", "ніжн"] },
  { value: "dark", stems: ["dark", "gloom", "sinister", "темн", "похмур", "зловіс"] },
  { value: "nostalgic", stems: ["nostalg", "memor", "wistful", "ностальг", "спогад"] },
];

const modifierLexicon: readonly Lexeme<Partial<Emotion>>[] = [
  { value: { brightness: 0.25 }, stems: ["bright", "sparkl", "shimmer", "світл", "яскрав", "блиск"] },
  { value: { brightness: -0.1, valence: 0.1 }, stems: ["warm", "cozy", "cosy", "тепл", "затишн"] },
  { value: { brightness: 0.1, valence: -0.15 }, stems: ["cold", "icy", "холодн", "крижан"] },
  { value: { density: 0.25 }, stems: ["dense", "busy", "rich", "full", "щільн", "насичен", "густ"] },
  { value: { density: -0.25 }, stems: ["sparse", "minimal", "simple", "рідк", "мінімал", "простий", "проста", "просте"] },
  { value: { arousal: -0.2 }, stems: ["slow", "lazy", "повільн", "лінив", "неквапл"] },
  { value: { arousal: 0.2 }, stems: ["fast", "quick", "intense", "швидк", "інтенсивн"] },
  { value: { valence: -0.15 }, stems: ["minor", "мінор"] },
  { value: { valence: 0.15 }, stems: ["major", "мажор"] },
];

const instrumentLexicon: readonly Lexeme<readonly Role[]>[] = [
  { value: ["kick", "snare", "hat"], stems: ["drum", "beat", "percuss", "барабан", "ударн", "біт", "перкус"] },
  { value: ["bass"], stems: ["bass", "бас"] },
  { value: ["pad"], stems: ["pad", "strings", "пед", "пэд", "струнн"] },
  { value: ["chords"], stems: ["piano", "keys", "chord", "rhodes", "фортеп", "піаніно", "клавіш", "акорд"] },
  { value: ["arp"], stems: ["arp", "арпедж"] },
  { value: ["lead"], stems: ["melod", "lead", "solo", "мелод", "соло"] },
];

const shapeLexicon: readonly Lexeme<JourneyShape>[] = [
  { value: "arc", stems: ["build", "climax", "crescendo", "rising", "нароста", "кульмінац", "крещендо", "розгорта"] },
  { value: "wave", stems: ["wave", "pulsing", "хвиля", "хвилі", "хвилями", "хвилях", "хвилеподіб"] },
  { value: "return", stems: ["return", "back to", "поверта", "назад"] },
];

const negations = ["no", "without", "без", "not", "не"];
const diminishers = ["bit", "touch", "hint", "little", "slight", "трохи", "дещо", "нотк", "відтін", "домішк", "трішки"];
const transitions = ["then", "later", "becoming", "becomes", "into", "потім", "пізніше", "згодом", "стає", "переходить", "перетікає"];

const DEFAULT_BARS = 64;

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}#&]+/gu) ?? [];
}

/** Index of the first token where `stem` matches (multi-word stems match consecutive words), or -1. */
function findStem(tokens: readonly string[], stem: string): number {
  const words = stem.split(" ");
  for (let index = 0; index + words.length <= tokens.length; index++) {
    const last = words.length - 1;
    const ok = words.every((word, offset) => {
      const token = tokens[index + offset];
      if (word.endsWith("$")) return token === word.slice(0, -1);
      return offset === last ? token.startsWith(word) : token === word;
    });
    if (ok) return index;
  }
  return -1;
}

interface Hit<T> { readonly value: T; readonly index: number; readonly term: string; readonly length: number }

function findAll<T>(tokens: readonly string[], lexicon: readonly Lexeme<T>[]): Hit<T>[] {
  const hits: Hit<T>[] = [];
  for (const lexeme of lexicon) {
    for (const stem of lexeme.stems) {
      const index = findStem(tokens, stem);
      if (index >= 0) {
        hits.push({ value: lexeme.value, index, term: tokens.slice(index, index + stem.split(" ").length).join(" "), length: stem.split(" ").length });
        break;
      }
    }
  }
  // A word inside a longer match belongs to it: "doom metal" is doom, not doom plus metal.
  const covers = (outer: Hit<T>, inner: Hit<T>) => outer !== inner && outer.length > inner.length
    && outer.index <= inner.index && inner.index + inner.length <= outer.index + outer.length;
  return hits.filter((hit) => !hits.some((other) => covers(other, hit)));
}

/** True when one of `words` occurs in the `window` tokens before `index` (as a prefix, or exactly when `exact`). */
const precededBy = (tokens: readonly string[], index: number, words: readonly string[], window: number, exact = false) =>
  tokens.slice(Math.max(0, index - window), index)
    .some((token) => words.some((word) => exact ? token === word : token.startsWith(word)));

/** True when the text names at least one style or emotion. */
function namesMusic(text: string): boolean {
  const tokens = tokenize(text);
  return findAll(tokens, styleLexicon).length > 0 || findAll(tokens, emotionLexicon).length > 0;
}

/**
 * Rewrite "from X to Y" (or "від X до Y") as "X then Y", but only when both X
 * and the words after "to" (up to the next punctuation) name a style or
 * emotion. "From the first bar to the last" stays ordinary text.
 */
function markFromTo(text: string, pattern: RegExp): string {
  return text.replace(pattern, (match: string, lead: string, inner: string, tail: string, offset: number, whole: string) => {
    const after = whole.slice(offset + match.length).split(/[,.;!?]/u)[0];
    return namesMusic(inner) && namesMusic(after) ? `${lead}${inner} then${tail}` : match;
  });
}

/**
 * Split a prompt into ordered segments at transition words and "from … to …".
 *
 * A segment that names no style or emotion is merged into its neighbour, so
 * phrases like "get into the zone" do not create an empty keyframe.
 */
export function splitSegments(prompt: string): string[][] {
  const arrows = prompt.replace(/->|→|=>/g, " then ");
  const marked = markFromTo(markFromTo(arrows, /(^|\s)from(\s.+?\s)to(\s)/giu), /(^|\s)від(\s.+?\s)до(\s)/giu);
  const raw: string[][] = [[]];
  for (const token of tokenize(marked)) {
    if (transitions.includes(token)) raw.push([]);
    else raw[raw.length - 1].push(token);
  }
  const segments: string[][] = [];
  for (const segment of raw.filter((tokens) => tokens.length > 0)) {
    const meaningful = namesMusic(segment.join(" "));
    if (!meaningful && segments.length > 0) segments[segments.length - 1].push(...segment);
    else if (segments.length > 0 && !namesMusic(segments[segments.length - 1].join(" "))) segments[segments.length - 1].push(...segment);
    else segments.push([...segment]);
  }
  return segments;
}

interface SegmentReading {
  readonly styles: Partial<Record<StyleId, number>>;
  readonly emotion: Emotion | null;
}

function readSegment(tokens: readonly string[], matches: PromptMatch[]): SegmentReading {
  const styles: Partial<Record<StyleId, number>> = {};
  const negated = (hit: Hit<unknown>) => precededBy(tokens, hit.index, negations, 2, true);
  for (const hit of findAll(tokens, styleLexicon)) {
    if (negated(hit)) {
      matches.push({ term: hit.term, category: "style", detail: `${styleProfiles[hit.value].label} excluded` });
      continue;
    }
    const weight = precededBy(tokens, hit.index, diminishers, 3) ? 0.35 : 1;
    styles[hit.value] = Math.max(styles[hit.value] ?? 0, weight);
    matches.push({ term: hit.term, category: "style", detail: `${styleProfiles[hit.value].label}${weight < 1 ? " (a touch)" : ""}` });
  }
  let emotion: Emotion | null = null;
  let count = 0;
  for (const hit of findAll(tokens, emotionLexicon)) {
    if (negated(hit)) {
      matches.push({ term: hit.term, category: "emotion", detail: `not ${hit.value}` });
      continue;
    }
    count++;
    // Running average, so every named emotion weighs the same.
    emotion = emotion === null ? emotionPresets[hit.value] : mixEmotion(emotion, emotionPresets[hit.value], 1 / count);
    matches.push({ term: hit.term, category: "emotion", detail: hit.value });
  }
  for (const hit of findAll(tokens, modifierLexicon)) {
    emotion = shiftEmotion(emotion ?? neutralEmotion, hit.value);
    matches.push({ term: hit.term, category: "modifier", detail: describeShift(hit.value) });
  }
  return { styles, emotion };
}

function describeShift(shift: Partial<Emotion>): string {
  return Object.entries(shift).map(([axis, amount]) => `${axis} ${amount! > 0 ? "+" : ""}${amount}`).join(", ");
}

const emotionDefaultStyle: Record<EmotionPreset, StyleId> = {
  calm: "ambient", dreamy: "ambient", sad: "lofi", nostalgic: "lofi", romantic: "lofi", happy: "house",
  energetic: "house", tense: "techno", angry: "metal", dark: "techno", epic: "cinematic", mysterious: "cinematic",
};

function nearestPreset(emotion: Emotion): EmotionPreset {
  const distance = (preset: Emotion) => Object.keys(emotion).reduce((sum, key) =>
    sum + (emotion[key as keyof Emotion] - preset[key as keyof Emotion]) ** 2, 0);
  return (Object.keys(emotionPresets) as EmotionPreset[])
    .reduce((best, preset) => distance(emotionPresets[preset]) < distance(emotionPresets[best]) ? preset : best);
}

function evenly<T>(values: readonly T[]): { at: number; value: T }[] {
  return values.map((value, index) => ({ at: values.length === 1 ? 0 : index / (values.length - 1), value }));
}

function buildStyleTimeline(readings: readonly SegmentReading[], fallback: Emotion): StyleTimeline {
  const mixes = readings.map((reading) => reading.styles).filter((mix) => Object.keys(mix).length > 0) as StyleMix[];
  if (mixes.length === 0) return [{ at: 0, mix: { [emotionDefaultStyle[nearestPreset(fallback)]]: 1 } }];
  return evenly(mixes).map(({ at, value }) => ({ at, mix: value }));
}

function buildEmotionCurve(readings: readonly SegmentReading[], shape: JourneyShape | undefined): EmotionCurve {
  const emotions = readings.map((reading) => reading.emotion).filter((emotion): emotion is Emotion => emotion !== null);
  if (emotions.length >= 2) {
    if (shape && shape !== "steady" && emotions.length === 2) return createJourney(emotions[0], emotions[1], shape);
    return evenly(emotions).map(({ at, value }) => ({ at, emotion: value }));
  }
  const single = emotions[0] ?? emotionPresets.calm;
  if (shape === "arc") {
    return createJourney(shiftEmotion(single, { arousal: -0.2, density: -0.2 }), shiftEmotion(single, { arousal: 0.1 }), "arc");
  }
  if (shape) return createJourney(single, shiftEmotion(single, { arousal: 0.25, tension: 0.2 }), shape);
  return [{ at: 0, emotion: single }];
}

function readRoles(tokens: readonly string[], matches: PromptMatch[]): Partial<Record<Role, number>> | undefined {
  const emphasis: Partial<Record<Role, number>> = {};
  for (const hit of findAll(tokens, instrumentLexicon)) {
    const muted = precededBy(tokens, hit.index, negations, 2, true);
    for (const role of hit.value) emphasis[role] = muted ? 0 : 1.6;
    matches.push({ term: hit.term, category: "instrument", detail: `${muted ? "mute" : "favour"} ${hit.value.join(", ")}` });
  }
  return Object.keys(emphasis).length > 0 ? emphasis : undefined;
}

function readTempo(text: string, matches: PromptMatch[]): number | undefined {
  const found = /(\d{2,3})\s*(?:bpm|уд(?:арів)?(?:\/хв)?)(?!\p{L})/iu.exec(text);
  if (!found) return undefined;
  const bpm = Math.min(300, Math.max(30, Number(found[1])));
  matches.push({ term: found[0], category: "tempo", detail: `${bpm} BPM` });
  return bpm;
}

function readLength(text: string, tokens: readonly string[], bpm: number, matches: PromptMatch[]): number {
  const fit = (bars: number) => Math.min(MAX_BARS, Math.max(8, Math.round(bars / 4) * 4));
  const barMatch = /(\d{1,3})\s*(?:bars?|такт(?:ів|и|у)?)(?!\p{L})/iu.exec(text);
  if (barMatch) {
    matches.push({ term: barMatch[0], category: "length", detail: `${fit(Number(barMatch[1]))} bars` });
    return fit(Number(barMatch[1]));
  }
  const minuteMatch = /(\d+(?:[.,]\d+)?)\s*(?:minutes?|mins?|хвилин[аиу]?|хв)(?!\p{L})/iu.exec(text);
  if (minuteMatch) {
    const bars = fit(Number(minuteMatch[1].replace(",", ".")) * bpm / 4);
    matches.push({ term: minuteMatch[0], category: "length", detail: `${bars} bars` });
    return bars;
  }
  const has = (...words: string[]) => words.some((word) => findStem(tokens, word) >= 0);
  if (has("short$", "корот")) return 32;
  if (has("long$", "довгий$", "довга$", "довге$", "довгу$")) return 128;
  return DEFAULT_BARS;
}

const englishTonics: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const ukrainianTonics: Record<string, number> = { до: 0, ре: 2, мі: 4, фа: 5, соль: 7, ля: 9, сі: 11 };

function readTonic(text: string, matches: PromptMatch[]): number | undefined {
  // A capital note name after "in"/"key of" ("in F#"), or any note name before major/minor ("a minor").
  // Lower-case "in a" is ordinary English, so it is not read as a key.
  const english = /\b(?:[Ii]n|[Kk]ey of)\s+([A-G])(#|♯|b|♭)?(?=[\s,.;]|$)/u.exec(text)
    ?? /\b([a-g])(#|♯|b|♭)?\s*(?:major|minor)\b/iu.exec(text);
  const ukrainian = /(?:^|\s)(до|ре|мі|фа|соль|ля|сі)(?:\s*(дієз|бемоль))?\s+(?:мажор|мінор)(?!\p{L})/iu.exec(text);
  let tonic: number | undefined;
  if (english) tonic = englishTonics[english[1].toLowerCase()] + (english[2] === "#" || english[2] === "♯" ? 1 : english[2] ? -1 : 0);
  else if (ukrainian) tonic = ukrainianTonics[ukrainian[1].toLowerCase()] + (ukrainian[2] === "дієз" ? 1 : ukrainian[2] ? -1 : 0);
  if (tonic === undefined) return undefined;
  const normalized = ((tonic % 12) + 12) % 12;
  matches.push({ term: (english ?? ukrainian)![0].trim(), category: "key", detail: `tonic ${normalized}` });
  return normalized;
}

function titleFrom(prompt: string): string | undefined {
  const words = prompt.trim().split(/\s+/).slice(0, 8).join(" ");
  if (words.length === 0) return undefined;
  const clipped = words.length > 60 ? `${words.slice(0, 59)}…` : words;
  return clipped.charAt(0).toUpperCase() + clipped.slice(1);
}

/**
 * Parse a free-text prompt into a musical intent.
 *
 * Never throws for text input: unknown words are ignored and sensible defaults
 * fill the gaps (64 bars; a style implied by the emotion; calm if no emotion).
 *
 * @param prompt - Any text, English or Ukrainian.
 * @returns A validated intent and the recognised terms.
 */
export function parsePrompt(prompt: string): ParsedPrompt {
  const matches: PromptMatch[] = [];
  const tokens = tokenize(prompt);
  const segments = splitSegments(prompt);
  const readings = (segments.length > 0 ? segments : [[]]).map((segment) => readSegment(segment, matches));
  // Words that named a style ("synth wave") must not also set the journey shape.
  const styleWords = new Set(findAll(tokens, styleLexicon).flatMap((hit) => tokens.slice(hit.index, hit.index + hit.length)));
  const shapeHit = findAll(tokens.filter((token) => !styleWords.has(token)), shapeLexicon)[0];
  if (shapeHit) matches.push({ term: shapeHit.term, category: "shape", detail: shapeHit.value });
  const emotion = buildEmotionCurve(readings, shapeHit?.value);
  const styles = buildStyleTimeline(readings, emotion[0].emotion);
  const bpm = readTempo(prompt, matches);
  const bars = readLength(prompt, tokens, bpm ?? blendStyles(styles[0].mix).bpm, matches);
  const intent = MusicIntentSchema.parse({
    title: titleFrom(prompt), bars, styles, emotion, bpm,
    tonic: readTonic(prompt, matches), roles: readRoles(tokens, matches),
  });
  return { intent, matches };
}

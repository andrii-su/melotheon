/**
 * The arranger: turns a {@link CompositionRequest} into a playable, validated
 * multi-bar {@link MusicPlanV2}.
 *
 * Per bar it samples the emotion curve and style timeline, shapes the emotion
 * with the section's energy/tension arc, and derives musical parameters. Per
 * section it picks a mode, a progression (recurring sections reuse and vary
 * theirs) and an evolved motif. Per phrase it decides which roles play. The
 * same request always yields the same plan.
 */
import { styleEffectDefaults } from "./effects";
import { z } from "zod";
import {
  MusicPlanV2Schema, type MusicBar, type MusicPlanV2, type MusicTrackV2, type TimelineBar,
} from "../domain/music-plan";
import {
  clampEmotion, EmotionCurveSchema, emotionToParameters, sampleCurve, type Emotion, type MusicalParameters,
} from "./emotion";
import type { NoteEvent } from "./events";
import { arcAt, generateForm, MAX_BARS, MIN_BARS, PHRASE_BARS, type ArcPoint, type Section, type SectionKind } from "./form";
import { stabilizeChords, type Cadence } from "./harmony";
import { developProgression, planTonics } from "./harmonic-plan";
import { developPhrase, type PhraseBar } from "./melody";
import { generateMotif, mutateMotif, type Motif } from "./motif";
import {
  arpPart, bassPart, chordsPart, drumPart, leadPart, padPart, type ArpDirection, type BarContext, type ChordSlot,
} from "./parts";
import { createRng, type Rng } from "./random";
import {
  blendStyles, mixAt, normalizeMix, roles, StyleTimelineSchema, styleProfiles, type BlendedStyle, type Role, type StyleMix,
} from "./styles";
import { keyName, melodicDegrees, modesByBrightness, romanNumeral, type Chord, type Key, type ModeName } from "./theory";

/** Validates a composition request. */
export const CompositionRequestSchema = z.strictObject({
  /** Any text; equal seeds and settings give equal music. */
  seed: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(120).optional(),
  bars: z.number().int().min(MIN_BARS).max(MAX_BARS),
  styles: StyleTimelineSchema,
  emotion: EmotionCurveSchema,
  /** Fixed tempo; otherwise derived from the styles and the opening emotion. */
  bpm: z.number().int().min(30).max(300).optional(),
  /** Tonic pitch class 0–11; otherwise chosen from the seed. */
  tonic: z.number().int().min(0).max(11).optional(),
  volume: z.number().min(0).max(1),
  /** "synth" plays only synth waveforms; otherwise styles may use sampled instruments. */
  instruments: z.enum(["sampled", "synth"]).optional(),
  /** Per-role emphasis: 0 mutes a role, 1 is neutral, 2 strongly favours it. */
  roles: z.partialRecord(z.enum(roles), z.number().min(0).max(2)).optional()
    .refine((emphasis) => emphasis === undefined || roles.some((role) => (emphasis[role] ?? 1) > 0), {
      message: "At least one role must be allowed to play",
    }),
});
/** What to compose: length, style timeline, emotion curve, and optional overrides. */
export type CompositionRequest = z.infer<typeof CompositionRequestSchema>;

const sectionRoleWeights: Record<SectionKind, Record<Role, number>> = {
  intro: { kick: 0, snare: 0, hat: 0.5, bass: 0.5, pad: 1, chords: 0.6, arp: 0.7, lead: 0.3 },
  build: { kick: 0.8, snare: 0.7, hat: 1, bass: 1, pad: 0.8, chords: 0.9, arp: 1, lead: 0.6 },
  drop: { kick: 1, snare: 1, hat: 1, bass: 1, pad: 0.6, chords: 1, arp: 1, lead: 1 },
  break: { kick: 0.25, snare: 0, hat: 0.7, bass: 0.8, pad: 1, chords: 0.7, arp: 0.6, lead: 1 },
  outro: { kick: 0.4, snare: 0.2, hat: 0.5, bass: 0.6, pad: 1, chords: 0.6, arp: 0.5, lead: 0.3 },
};

const roleGains: Record<Role, number> = { kick: 0.5, snare: 0.25, hat: 0.12, bass: 0.3, pad: 0.07, chords: 0.09, arp: 0.08, lead: 0.18 };

const cadences: Record<SectionKind, Cadence> = { intro: "open", build: "resolve", drop: "resolve", break: "suspend", outro: "open" };

interface BarState {
  readonly position: number;
  readonly section: Section;
  readonly sectionIndex: number;
  readonly arc: ArcPoint;
  readonly mix: StyleMix;
  readonly style: BlendedStyle;
  readonly emotion: Emotion;
  readonly params: MusicalParameters;
}

interface SectionPlan {
  readonly key: Key;
  readonly progression: readonly Chord[];
  readonly phrase: readonly PhraseBar[];
  readonly allowed: readonly number[];
}

/** Shape the user's emotion with the section arc: energy lifts arousal and density, the arc blends into tension. */
function shapeEmotion(base: Emotion, arc: ArcPoint): Emotion {
  return clampEmotion({
    ...base,
    arousal: base.arousal + (arc.energy - 0.6) * 0.6,
    density: base.density + (arc.energy - 0.6) * 0.7,
    tension: 0.55 * base.tension + 0.45 * arc.tension,
  });
}

function barStates(request: CompositionRequest, sections: readonly Section[]): BarState[] {
  const styleCache = new Map<string, BlendedStyle>();
  return Array.from({ length: request.bars }, (_, bar) => {
    const position = request.bars <= 1 ? 0 : bar / (request.bars - 1);
    const sectionIndex = sections.findIndex((section) => bar < section.startBar + section.bars);
    const section = sections[sectionIndex];
    const arc = arcAt(section, bar);
    const mix = mixAt(request.styles, position);
    const cacheKey = JSON.stringify(mix);
    const style = styleCache.get(cacheKey) ?? blendStyles(mix);
    styleCache.set(cacheKey, style);
    const emotion = shapeEmotion(sampleCurve(request.emotion, position), arc);
    return { position, section, sectionIndex, arc, mix, style, emotion, params: emotionToParameters(emotion) };
  });
}

/** Weight the style's modes by closeness to the emotion's mode. */
function chooseMode(rng: Rng, style: BlendedStyle, emotional: ModeName): ModeName {
  const target = modesByBrightness.indexOf(emotional);
  return rng.weighted(modesByBrightness.map((mode, index): [ModeName, number] => [
    mode, (style.modes[mode] + 0.1) * Math.exp(-1.2 * Math.abs(index - target)),
  ]));
}

/** A section kind's harmonic theme and how often the kind has appeared, for varied recurrences. */
interface ThemeMemory { readonly theme: readonly Chord[]; readonly count: number }

/** The section's chords, developed phrase by phrase from its kind's theme. */
function planProgression(rng: Rng, state: BarState, memory: Map<SectionKind, ThemeMemory>): Chord[] {
  const { section, style } = state;
  const remembered = memory.get(section.kind);
  const template = rng.weighted(style.progressions.map(([roots, weight]): [readonly number[], number] => [roots, weight]));
  const developed = developProgression(rng, {
    phrases: Math.ceil(section.bars / PHRASE_BARS),
    chordsPerPhrase: PHRASE_BARS * style.harmonicRhythm,
    tension: state.params.harmonicTension, extensions: style.extensions,
    cadence: cadences[section.kind],
    templates: [template, ...style.progressions.map(([roots]) => roots).filter((roots) => roots !== template)],
    theme: remembered?.theme, recurrence: remembered?.count ?? 0,
  });
  memory.set(section.kind, { theme: developed.theme, count: (remembered?.count ?? 0) + 1 });
  return [...developed.chords];
}

function planSections(rng: Rng, sections: readonly Section[], states: readonly BarState[], tonic: number): SectionPlan[] {
  const opening = states[0];
  const base = generateMotif(rng.fork("motif"), {
    density: 0.25 + 0.4 * opening.style.density, syncopation: opening.style.syncopation,
    stepwise: opening.style.stepwise, range: 9, allowed: [0, 1, 2, 3, 4, 5, 6],
  });
  const memory = new Map<SectionKind, ThemeMemory>();
  const lastDrop = sections.map((section) => section.kind).lastIndexOf("drop");
  const tonics = planTonics(rng.fork("keys"), sections.map((section) => section.kind), tonic, states.length);
  let motif: Motif = base;
  return sections.map((section, index) => {
    const sectionRng = rng.fork(`section-${index}`);
    const state = states[section.startBar];
    const mode = chooseMode(sectionRng.fork("mode"), state.style, state.params.mode);
    const allowed = melodicDegrees(mode, sectionRng.chance(state.style.pentatonic));
    if (index === lastDrop && index > 0) motif = base;
    else if (index > 0) motif = mutateMotif(sectionRng.fork("motif"), motif, state.params.variation * 0.6, allowed).motif;
    const key = { tonic: tonics[index], mode };
    return {
      key,
      progression: stabilizeChords(key, planProgression(sectionRng.fork("harmony"), state, memory)),
      phrase: developPhrase(sectionRng.fork("phrase"), motif, section.bars, state.params.variation, allowed),
      allowed,
    };
  });
}

/**
 * The chords sounding in one bar. In the last phrase of a build the harmony
 * speeds up: each bar also anticipates the next chord on beat three.
 */
function chordSlots(progression: readonly Chord[], barInSection: number, rhythm: BlendedStyle["harmonicRhythm"], section: Section): ChordSlot[] {
  const at = (index: number) => progression[index % progression.length];
  if (rhythm === 2) return [{ chord: at(2 * barInSection), step: 0, length: 8 }, { chord: at(2 * barInSection + 1), step: 8, length: 8 }];
  const index = rhythm === 0.5 ? Math.floor(barInSection / 2) : barInSection;
  const accelerating = section.kind === "build" && section.bars > PHRASE_BARS && barInSection >= section.bars - PHRASE_BARS;
  if (accelerating && at(index + 1).root !== at(index).root) {
    return [{ chord: at(index), step: 0, length: 8 }, { chord: at(index + 1), step: 8, length: 8 }];
  }
  return [{ chord: at(index), step: 0, length: 16 }];
}

const melodicRoles: readonly Role[] = ["pad", "chords", "lead", "arp"];
/** Roles that keep the pulse; every phrase keeps at least one of them when the style has any. */
export const rhythmRoles: readonly Role[] = ["kick", "snare", "hat", "bass"];
const drumRoleSet = new Set<Role>(["kick", "snare", "hat"]);

/** Decide which roles play during a phrase from style presence, section and emotion. */
function activeRoles(state: BarState, emphasis: CompositionRequest["roles"]): Set<Role> {
  const threshold = 0.85 - 0.55 * state.params.layering;
  const score = (role: Role) => {
    const base = state.style.roles[role] * sectionRoleWeights[state.section.kind][role] * (emphasis?.[role] ?? 1);
    return drumRoleSet.has(role) ? base * (0.4 + state.params.drumIntensity) : base;
  };
  const active = new Set(roles.filter((role) => score(role) > 0 && score(role) >= threshold));
  const best = (candidates: readonly Role[]) => candidates.reduce((top, role) => score(role) > score(top) ? role : top);
  if (!melodicRoles.some((role) => active.has(role)) && score(best(melodicRoles)) > 0) active.add(best(melodicRoles));
  // No phrase falls silent: keep a pulse and a second instrument among roles the style has and the user allows.
  const available = roles.filter((role) => state.style.roles[role] > 0 && (emphasis?.[role] ?? 1) > 0);
  const strongest = (candidates: readonly Role[]) => candidates.reduce((top, role) =>
    score(role) > score(top) || (score(role) === score(top) && state.style.roles[role] > state.style.roles[top]) ? role : top);
  const pulse = available.filter((role) => rhythmRoles.includes(role));
  if (pulse.length > 0 && !pulse.some((role) => active.has(role))) active.add(strongest(pulse));
  while (active.size < Math.min(2, available.length)) active.add(strongest(available.filter((role) => !active.has(role))));
  if (active.size === 0) {
    // Nothing scores in this section (e.g. only muted or absent roles): keep any role the user allowed.
    const allowed = roles.filter((role) => (emphasis?.[role] ?? 1) > 0);
    active.add(score(best(allowed)) > 0 ? best(allowed) : allowed[0]);
  }
  return active;
}

interface Voicings { pad: readonly number[]; chords: readonly number[] }

function roleEvents(role: Role, rng: Rng, context: BarContext, phraseBar: PhraseBar, plan: SectionPlan, voicings: Voicings, arp: ArpDirection): NoteEvent[] {
  switch (role) {
    case "kick": case "snare": case "hat": return drumPart(rng, context, role);
    case "bass": return bassPart(context);
    case "pad": { const part = padPart(context, voicings.pad); voicings.pad = part.voicing; return part.events; }
    case "chords": { const part = chordsPart(rng, context, voicings.chords); voicings.chords = part.voicing; return part.events; }
    case "arp": return arpPart(context, arp);
    case "lead": return leadPart(context, phraseBar.motif, plan.allowed);
  }
}

/** The tempo a bar's genre blend and mood ask for. */
function barTempo(state: Pick<BarState, "style" | "params">): number {
  const damped = 1 + (state.params.tempoFactor - 1) * 0.5;
  // The mood moves the tempo, but within the genres' own range, so a calm house track is still house.
  const { min, max } = state.style.bpmRange;
  const moved = Math.min(Math.floor(max), Math.max(Math.ceil(min), Math.round(state.style.bpm * damped)));
  return Math.min(300, Math.max(30, moved));
}

/** Smaller tempo moves than this are ignored, so the tempo does not wobble with every mood change. */
export const MIN_TEMPO_STEP = 2;
/** The largest tempo change at one phrase start; bigger moves glide over several phrases. */
export const MAX_TEMPO_STEP = 12;

/**
 * The tempo of every bar: it follows the genre path (and the mood), changing
 * only at phrase starts, by at least {@link MIN_TEMPO_STEP} and at most
 * {@link MAX_TEMPO_STEP} BPM at a time. A fixed tempo holds throughout.
 */
export function tempoCurve(states: readonly Pick<BarState, "section" | "style" | "params">[], fixed?: number): number[] {
  if (fixed !== undefined) return states.map(() => fixed);
  let current = 0;
  return states.map((state, bar) => {
    const wanted = barTempo(state);
    if (bar === 0) current = wanted;
    else if ((bar - state.section.startBar) % PHRASE_BARS === 0 && Math.abs(wanted - current) >= MIN_TEMPO_STEP) {
      current += Math.max(-MAX_TEMPO_STEP, Math.min(MAX_TEMPO_STEP, wanted - current));
    }
    return current;
  });
}

function styleLabel(mix: StyleMix): string {
  const entries = Object.entries(mix) as [keyof typeof styleProfiles, number][];
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  return entries
    .sort((a, b) => b[1] - a[1])
    .filter(([, weight], index) => index === 0 || weight / total >= 0.15)
    .map(([id]) => styleProfiles[id].label)
    .join(" + ");
}

/** The mix normalised and rounded to 0.001, without zero weights, to keep the stored timeline small. */
function roundMix(mix: StyleMix): StyleMix {
  return Object.fromEntries(normalizeMix(mix).flatMap(([id, weight]) => {
    const rounded = Math.round(weight * 1000) / 1000;
    return rounded > 0 ? [[id, rounded]] : [];
  }));
}

function averageMix(states: readonly BarState[]): StyleMix {
  const sum: StyleMix = {};
  for (const state of states) {
    for (const [id, weight] of Object.entries(state.mix) as [keyof StyleMix, number][]) sum[id] = (sum[id] ?? 0) + weight;
  }
  return sum;
}

/**
 * Compose a full arrangement.
 *
 * @param input - Composition request; validated with {@link CompositionRequestSchema}.
 * @returns A validated version-2 plan with tracks, sections and a per-bar timeline.
 * @throws {z.ZodError} When the request is invalid.
 */
export function compose(input: CompositionRequest): MusicPlanV2 {
  const request = CompositionRequestSchema.parse(input);
  const rng = createRng(request.seed);
  const sections = generateForm(rng.fork("form"), request.bars);
  const states = barStates(request, sections);
  const tonic = request.tonic ?? rng.fork("key").int(0, 11);
  const plans = planSections(rng.fork("sections"), sections, states, tonic);
  const arp = rng.fork("arp").pick<ArpDirection>(["up", "down", "upDown"]);
  const overallMix = averageMix(states);
  const overall = blendStyles(overallMix);
  const effects = styleEffectDefaults(overallMix);
  const bars: Partial<Record<Role, MusicBar[]>> = {};
  const voicings: Voicings = { pad: [], chords: [] };
  const timeline: TimelineBar[] = [];
  const tempos = tempoCurve(states, request.bpm);
  let active = new Set<Role>();

  states.forEach((state, bar) => {
    const plan = plans[state.sectionIndex];
    const barInSection = bar - state.section.startBar;
    if (barInSection % PHRASE_BARS === 0) active = activeRoles(state, request.roles);
    const context: BarContext = {
      key: plan.key, slots: chordSlots(plan.progression, barInSection, state.style.harmonicRhythm, state.section),
      params: state.params, style: state.style,
      isSectionEnd: barInSection === state.section.bars - 1, isBuild: state.section.kind === "build", section: state.section.kind,
      isBreak: state.section.kind === "break",
    };
    const fills = context.isBreak && context.isSectionEnd && state.style.roles.snare > 0 && (request.roles?.snare ?? 1) > 0;
    // The fill is bar-local: the phrase's own roles stay as chosen.
    const playing = fills ? new Set([...active, "snare" as const]) : active;
    // A break opens its filter towards the next section, like a riser.
    const riser = context.isBreak ? 0.7 + 0.6 * (state.section.bars <= 1 ? 1 : barInSection / (state.section.bars - 1)) : 1;
    const phraseBar = plan.phrase[barInSection];
    for (const role of roles) {
      const events = playing.has(role)
        ? roleEvents(role, rng.fork(`bar-${bar}-${role}`), context, phraseBar, plan, voicings, arp)
        : [];
      const lift = drumRoleSet.has(role) ? 1 : riser;
      const cutoff = state.params.cutoff * overall.timbres[role].brightness * (0.5 + state.arc.energy) * lift;
      (bars[role] ??= []).push({ events: events.map((event) => ({ ...event, pitches: [...event.pitches] })), level: state.params.loudness, cutoff: Math.round(Math.min(18000, Math.max(80, cutoff))) });
    }
    timeline.push({
      chord: romanNumeral(plan.key, context.slots[0].chord), style: styleLabel(state.mix), mode: plan.key.mode, key: keyName(plan.key),
      energy: state.arc.energy, tension: state.emotion.tension, valence: state.emotion.valence,
      arousal: state.emotion.arousal, motif: [...phraseBar.applied], mix: roundMix(state.mix),
      ...(request.bpm === undefined ? { bpm: tempos[bar] } : {}),
    });
  });

  const tracks: MusicTrackV2[] = roles
    .filter((role) => bars[role]!.some((entry) => entry.events.length > 0))
    .map((role) => {
      const { brightness: _unused, sound, ...synth } = overall.timbres[role];
      const timbre = sound !== undefined && request.instruments !== "synth" ? { ...synth, sound } : synth;
      const gain = Math.min(1, roleGains[role] * overall.levels[role] * request.volume);
      const effect = effects[role];
      return { id: role, role, timbre, gain, bars: bars[role]!, ...(effect ? { effect: { ...effect } } : {}) };
    });
  const opening = plans[0].key;
  return MusicPlanV2Schema.parse({
    version: 2,
    title: request.title ?? `${styleLabel(states[0].mix)} in ${keyName(opening)}`,
    bpm: tempos[0],
    swing: overall.swing,
    key: keyName(opening),
    seed: request.seed,
    bars: request.bars,
    sections: sections.map((section) => ({ ...section })),
    tracks,
    timeline,
  });
}

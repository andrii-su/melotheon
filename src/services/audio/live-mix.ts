/**
 * The mixer values the Strudel session reads while playing. Patterns read
 * them through `signal()` at query time, so a change is heard at the next
 * scheduler tick without re-composing or restarting playback.
 */
import { neutralEffects, resolveEffects, stripGain, type EffectParams, type Strip } from "../../engine/effects";
import { roles, type Role } from "../../engine/styles";

/** One instrument's live effect values and gain (0 when muted or not soloed). */
export interface LiveStrip extends EffectParams {
  readonly gain: number;
}

const neutralStrip: LiveStrip = { ...neutralEffects, gain: 1 };
let current: Record<Role, LiveStrip> = Object.fromEntries(roles.map((role) => [role, neutralStrip])) as Record<Role, LiveStrip>;

/** Apply resolved mixer strips; playing patterns pick them up at their next query. */
export function setLiveMix(strips: Record<Role, Strip>): void {
  current = Object.fromEntries(roles.map((role) => [role, {
    ...resolveEffects(strips[role].preset, strips[role].amount, role), gain: stripGain(strips, role),
  }])) as Record<Role, LiveStrip>;
}

/** Return every role to neutral effects at full gain. */
export function resetLiveMix(): void {
  current = Object.fromEntries(roles.map((role) => [role, neutralStrip])) as Record<Role, LiveStrip>;
}

/** The live values for `role`. */
export function liveStrip(role: Role): LiveStrip {
  return current[role];
}

/** Delay time in seconds for `beats` quarter notes at `cps` cycles (four-beat bars) per second. */
export function delaySeconds(beats: number, cps: number): number {
  return beats / (4 * cps);
}

/**
 * Superdough orbit for a role. Reverb and delay are per orbit, so each
 * instrument gets its own to keep its effect settings separate.
 */
export function orbitOf(role: Role): number {
  return roles.indexOf(role) + 1;
}

/** Strudel controls the session sets live on every v2 track. */
export const liveControlNames = [
  "postgain", "room", "roomsize", "delay", "delaytime", "delayfeedback",
  "distort", "shape", "crush", "hpf", "phaser", "pan",
] as const;
/** One live Strudel control. */
export type LiveControlName = typeof liveControlNames[number];

/**
 * `role`'s live values as Strudel controls. Effects at their neutral value are
 * `undefined`: superdough then skips their audio nodes instead of running them
 * transparently on every note.
 *
 * @param cps - Cycles per second of the playing plan, for the delay time.
 */
export function liveControls(role: Role, cps: number): Record<LiveControlName, number | undefined> {
  const strip = current[role];
  const unless = (value: number, neutral: number) => value === neutral ? undefined : value;
  return {
    // Waveshaping boosts small signals by (1 + shape) / (1 - shape); take it back so presets keep their level.
    postgain: strip.gain * (1 - strip.shape) / (1 + strip.shape),
    room: strip.room,
    roomsize: strip.roomSize,
    delay: strip.delay,
    delaytime: delaySeconds(strip.delayBeats, cps),
    delayfeedback: strip.delayFeedback,
    distort: unless(strip.distort, neutralEffects.distort),
    shape: unless(strip.shape, neutralEffects.shape),
    crush: unless(strip.crushBits, neutralEffects.crushBits),
    hpf: unless(strip.hpf, neutralEffects.hpf),
    phaser: unless(strip.phaser, neutralEffects.phaser),
    pan: unless(strip.pan, neutralEffects.pan),
  };
}

/**
 * The low-pass cutoff for a bar of `role`: the arrangement's cutoff scaled and
 * capped by the role's effects, and kept above its high-pass so a band never closes.
 */
export function liveCutoff(role: Role, cutoff: number): number {
  const strip = current[role];
  const lowPass = Math.min(cutoff * strip.lpfScale, strip.lpfCeiling);
  return strip.hpf > neutralEffects.hpf ? Math.max(lowPass, strip.hpf * 1.5) : lowPass;
}

/**
 * The mixer values the Strudel session reads while playing. Patterns read
 * them through `signal()` at query time, so a change is heard at the next
 * scheduler tick without re-composing or restarting playback.
 */
import { mixBar, neutralAutoBar, withMaster, type AutoBar, type MasterOverrides, type MixedBar } from "../../engine/auto-mix";
import { neutralEffects, stripGain, type EffectParams, type MixerOverrides } from "../../engine/effects";
import { roles, type Role } from "../../engine/styles";

/** One instrument's live effect values and gain (0 when muted or not soloed). */
export interface LiveStrip extends EffectParams {
  readonly gain: number;
}

type LiveBar = Readonly<Record<Role, LiveStrip>>;

let overrides: MixerOverrides = {};
let master: MasterOverrides = {};
/** Live values per plan mix, computed on first use and dropped when the overrides change. */
let cache = new WeakMap<readonly AutoBar[], readonly LiveBar[]>();
const neutralMix: readonly AutoBar[] = [neutralAutoBar];

function liveBar({ strips, master: bus }: MixedBar): LiveBar {
  return Object.fromEntries(roles.map((role) => [role, {
    ...withMaster(strips[role].effect, bus, role), gain: stripGain(strips, role) * bus.level,
  }])) as LiveBar;
}

/**
 * Apply the user's mixer and master overrides to every plan; playing patterns
 * pick them up at their next query.
 */
export function setMixOverrides(mixer: MixerOverrides, masterOverrides: MasterOverrides): void {
  overrides = mixer;
  master = masterOverrides;
  cache = new WeakMap();
}

/** Drop every override: all plans play their automatic mix. */
export function resetLiveMix(): void {
  setMixOverrides({}, {});
}

/**
 * The live values for `role` in bar `bar` of a plan's automatic `mix` (bars
 * past the end wrap around, as playback loops); with no mix, neutral.
 */
export function liveStrip(role: Role, bar = 0, mix: readonly AutoBar[] = neutralMix): LiveStrip {
  let bars = cache.get(mix);
  if (!bars) {
    bars = (mix.length > 0 ? mix : neutralMix).map((auto) => liveBar(mixBar(auto, overrides, master)));
    cache.set(mix, bars);
  }
  return bars[((bar % bars.length) + bars.length) % bars.length][role];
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
 * `role`'s live values in `bar` as Strudel controls. Effects at their neutral value are
 * `undefined`: superdough then skips their audio nodes instead of running them
 * transparently on every note.
 *
 * @param cps - Cycles per second of the playing plan, for the delay time.
 */
export function liveControls(role: Role, cps: number, bar = 0, mix?: readonly AutoBar[]): Record<LiveControlName, number | undefined> {
  const strip = liveStrip(role, bar, mix);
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
 * The low-pass cutoff of `role` in `bar`: the arrangement's cutoff scaled and
 * capped by the role's effects, and kept above its high-pass so a band never closes.
 */
export function liveCutoff(role: Role, cutoff: number, bar = 0, mix?: readonly AutoBar[]): number {
  const strip = liveStrip(role, bar, mix);
  const lowPass = Math.min(cutoff * strip.lpfScale, strip.lpfCeiling);
  return strip.hpf > neutralEffects.hpf ? Math.max(lowPass, strip.hpf * 1.5) : lowPass;
}

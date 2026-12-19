import { beforeEach, expect, it } from "vitest";
import { neutralAutoBar, type AutoBar } from "../../engine/auto-mix";
import { roles } from "../../engine/styles";
import { delaySeconds, liveControls, liveCutoff, liveStrip, orbitOf, resetLiveMix, setMixOverrides } from "./live-mix";

beforeEach(() => resetLiveMix());


it("starts neutral and loud", () => {
  expect(liveStrip("lead")).toMatchObject({ gain: 1, room: 0, distort: 0, crushBits: 16, lpfScale: 1, pan: 0.5 });
});

it("resolves presets and solo into live values", () => {
  setMixOverrides({ lead: { solo: true, preset: "overdrive", amount: 1 } }, {});
  expect(liveStrip("lead").distort).toBe(0.6);
  expect(liveStrip("lead").gain).toBe(1);
  expect(liveStrip("bass").gain).toBe(0);
});

it("converts delay beats to seconds", () => {
  // 0.5 cycles per second is 120 BPM: a dotted eighth (0.75 beats) lasts 0.375 s.
  expect(delaySeconds(0.75, 0.5)).toBe(0.375);
});

it("gives every role its own orbit", () => {
  expect(new Set(roles.map(orbitOf)).size).toBe(roles.length);
  expect(Math.min(...roles.map(orbitOf))).toBe(1);
});

it("omits effects at their neutral value, so superdough adds no nodes", () => {
  expect(liveControls("lead", 0.5)).toEqual({
    postgain: 1, room: 0, roomsize: 2, delay: 0, delaytime: 0.375, delayfeedback: 0.3,
    distort: undefined, shape: undefined, crush: undefined, hpf: undefined, phaser: undefined, pan: undefined,
  });
});

it("passes changed effects as Strudel controls", () => {
  setMixOverrides({ lead: { preset: "telephone", amount: 1 }, arp: { preset: "wide", amount: 1 } }, {});
  expect(liveControls("lead", 0.5)).toMatchObject({ hpf: 500, crush: 12, shape: 0.25 });
  expect(liveControls("arp", 0.5).pan).toBe(0.75);
});

it("keeps a telephone band audible even on dark, low-cutoff bars", () => {
  setMixOverrides({ bass: { preset: "telephone", amount: 1 } }, {});
  // The high-pass sits at 500 Hz; the low-pass must stay above it.
  expect(liveCutoff("bass", 600)).toBeGreaterThanOrEqual(750);
  expect(liveCutoff("bass", 12000)).toBeLessThanOrEqual(3000);
  expect(liveCutoff("lead", 900)).toBe(900);
});

it("compensates the level boost of saturation", () => {
  setMixOverrides({ lead: { preset: "overdrive", amount: 1 } }, {});
  // shape 0.3 boosts small signals by (1 + 0.3) / (1 - 0.3); postgain takes it back.
  expect(liveControls("lead", 0.5).postgain).toBeCloseTo(0.7 / 1.3, 5);
  expect(liveControls("bass", 0.5).postgain).toBe(1);
});

it("plays each bar's own automatic values, per plan, and wraps around as playback loops", () => {
  const driven: AutoBar = { ...neutralAutoBar, strips: { ...neutralAutoBar.strips, lead: { volume: 0.5, shares: { overdrive: 1 } } } };
  const plan: readonly AutoBar[] = [neutralAutoBar, driven];
  const other: readonly AutoBar[] = [driven];
  expect(liveStrip("lead", 0, plan).distort).toBe(0);
  expect(liveStrip("lead", 1, plan).distort).toBe(0.6);
  expect(liveStrip("lead", 3, plan).gain).toBe(0.5);
  expect(liveControls("lead", 0.5, 1, plan).distort).toBe(0.6);
  // Another plan (an endless chapter queued next) keeps its own values at the same bar.
  expect(liveStrip("lead", 0, other).distort).toBe(0.6);
  // Overrides apply to every plan.
  setMixOverrides({ lead: { volume: 0.2 } }, {});
  expect(liveStrip("lead", 1, plan).gain).toBe(0.2);
  expect(liveStrip("lead", 0, other).gain).toBe(0.2);
});

it("applies the master level, space and tone, and a muted strip stays silent", () => {
  setMixOverrides({ bass: { muted: true } }, { level: 0.5, space: 0.4, tone: 0.5 });
  expect(liveStrip("lead").gain).toBe(0.5);
  expect(liveStrip("bass").gain).toBe(0);
  expect(liveStrip("pad").room).toBeCloseTo(0.4, 9);
  expect(liveStrip("kick").room).toBe(0);
  expect(liveCutoff("lead", 1000)).toBe(500);
});

it("plays the master drive as waveshaping and takes back its small-signal boost", () => {
  setMixOverrides({}, { drive: 1 });
  const bass = liveControls("bass", 0.5);
  // Full drive reaches the bass at shape 0.5: postgain takes back its (1 + 0.5) / (1 - 0.5) boost.
  expect(bass.shape).toBeCloseTo(0.5, 9);
  expect(bass.postgain).toBeCloseTo(0.5 / 1.5, 9);
  expect(liveControls("hat", 0.5).shape).toBeLessThan(bass.shape!);
});

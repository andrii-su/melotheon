import { describe, expect, it } from "vitest";
import { MusicPlanV2Schema } from "../domain/music-plan";
import { compileMusicPlan } from "../services/audio/strudel-audio-engine";
import { compose, type CompositionRequest } from "./arrange";
import { emotionDimensions, type Emotion } from "./emotion";
import { createRng, type Rng } from "./random";
import { roles, styleIds, type StyleMix } from "./styles";

function randomEmotion(rng: Rng): Emotion {
  // Favour the extremes, where clamping and thresholds are most likely to break.
  const value = () => rng.weighted([[0, 1], [1, 1], [rng.next(), 2]]);
  return Object.fromEntries(emotionDimensions.map((dimension) => [dimension, value()])) as Emotion;
}

function randomMix(rng: Rng): StyleMix {
  const mix: StyleMix = {};
  for (let index = rng.int(1, 3); index > 0; index--) mix[rng.pick(styleIds)] = 0.05 + rng.next() * 0.95;
  return mix;
}

function randomRequest(seed: number): CompositionRequest {
  const rng = createRng(`property-${seed}`);
  const emphasis = Object.fromEntries(roles.filter(() => rng.chance(0.3)).map((role) => [role, rng.pick([0, 0, 1.6, 2])]));
  const allowed = roles.some((role) => (emphasis[role] ?? 1) > 0);
  return {
    seed: `s${seed}`,
    bars: rng.int(4, 256),
    volume: rng.next(),
    styles: rng.chance(0.5) ? [{ at: 0, mix: randomMix(rng) }] : [{ at: rng.next() * 0.5, mix: randomMix(rng) }, { at: 1, mix: randomMix(rng) }],
    emotion: rng.chance(0.5) ? [{ at: 0, emotion: randomEmotion(rng) }] : [{ at: 0, emotion: randomEmotion(rng) }, { at: 1, emotion: randomEmotion(rng) }],
    bpm: rng.chance(0.3) ? rng.int(30, 300) : undefined,
    tonic: rng.chance(0.3) ? rng.int(0, 11) : undefined,
    roles: allowed && Object.keys(emphasis).length > 0 ? emphasis : undefined,
  };
}

describe("compose (property)", () => {
  it("always yields a valid, compilable plan for random valid requests", () => {
    for (let seed = 0; seed < 40; seed++) {
      const request = randomRequest(seed);
      const plan = compose(request);
      expect(MusicPlanV2Schema.safeParse(plan).success, JSON.stringify(request)).toBe(true);
      expect(plan.bars).toBe(request.bars);
      expect(() => compileMusicPlan(plan)).not.toThrow();
      if (seed % 10 === 0) expect(compose(request)).toEqual(plan);
    }
  }, 30_000);
});

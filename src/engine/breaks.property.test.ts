import { describe, expect, it } from "vitest";
import { compose, rhythmRoles } from "./arrange";
import { emotionDimensions, type Emotion } from "./emotion";
import { PHRASE_BARS } from "./form";
import { createRng } from "./random";
import { roles, styleIds, styleProfiles } from "./styles";

function randomEmotion(seed: number): Emotion {
  const rng = createRng(`e${seed}`);
  return Object.fromEntries(emotionDimensions.map((dimension) => [dimension, rng.next()])) as Emotion;
}

describe("breaks (property)", () => {
  it("no mid-piece phrase falls silent and no break runs long", () => {
    for (const style of styleIds) {
      const available = roles.filter((role) => styleProfiles[style].roles[role] > 0);
      const hasPulse = available.some((role) => rhythmRoles.includes(role));
      for (let seed = 0; seed < 100; seed++) {
        const plan = compose({
          seed: `p${seed}`, bars: 64, volume: 0.8,
          styles: [{ at: 0, mix: { [style]: 1 } }], emotion: [{ at: 0, emotion: randomEmotion(seed) }],
        });
        for (const section of plan.sections) {
          if (section.kind === "break") expect(section.bars, `${style} p${seed}`).toBeLessThanOrEqual(4);
          if (section.kind === "intro" || section.kind === "outro") continue;
          const end = section.startBar + section.bars;
          for (let from = section.startBar; from < end; from += PHRASE_BARS) {
            const to = Math.min(end, from + PHRASE_BARS);
            const sounding = plan.tracks.filter((track) => track.bars.slice(from, to).some((bar) => bar.events.length > 0));
            const where = `${style} p${seed} ${section.kind} bars ${from}-${to}`;
            expect(sounding.length, where).toBeGreaterThanOrEqual(Math.min(2, available.length));
            if (hasPulse) expect(sounding.some((track) => rhythmRoles.includes(track.role)), where).toBe(true);
          }
        }
      }
    }
  }, 120_000);
});

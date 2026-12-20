import { describe, expect, it } from "vitest";
import { neutralAutoBar } from "../../engine/auto-mix";
import { compileMusicPlan, startingAt, StrudelAudioEngine, type CompiledPlan, type StrudelSession } from "./strudel-audio-engine";
import type { MusicPlan } from "../../domain/music-plan";
import { compose } from "../../engine/arrange";
import { emotionPresets } from "../../engine/emotion";

const plan: MusicPlan = {
  version: 1, title: "Test", bpm: 120,
  tracks: [{ id: "lead", instrument: "sine", notes: [60, null, 64, 67], gain: 0.2 }],
};

function session() {
  let playing = false;
  let starts = 0;
  const continued: CompiledPlan[] = [];
  const runtime: StrudelSession = {
    resume: async () => {},
    start: async () => { playing = true; starts++; },
    continueWith: async (next) => {
      if (!playing) throw new Error("Nothing is playing");
      continued.push(next);
      return 2.5;
    },
    stop: () => { playing = false; },
    suspend: async () => {},
  };
  return { runtime, playing: () => playing, starts: () => starts, continued };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("MusicPlan compilation", () => {
  it("converts a four-beat bar at 120 BPM into half a cycle per second", () => {
    expect(compileMusicPlan(plan)).toEqual({
      cps: 0.5,
      barCps: [0.5],
      bars: 1,
      tracks: [{ notes: "60 ~ 64 67", instrument: "sine", gain: 0.2 }],
      mix: [neutralAutoBar],
    });
  });

  it("preserves multiple voices and rests without evaluating code", () => {
    const result = compileMusicPlan({ ...plan, tracks: [
      ...plan.tracks, { id: "bass", instrument: "triangle", notes: [36, null], gain: 0.1 },
    ] });
    expect(result.tracks[1]).toEqual({ notes: "36 ~", instrument: "triangle", gain: 0.1 });
  });
});

describe("MusicPlan v2 compilation", () => {
  it("compiles bars into per-bar patterns with envelope, filter and swing", () => {
    const bar = { events: [{ step: 0, length: 4, pitches: [36], velocity: 1 }], level: 0.5, cutoff: 900 };
    const result = compileMusicPlan({
      version: 2, title: "Two bars", bpm: 120, swing: 0.3, key: "C ionian", seed: "s", bars: 2,
      sections: [{ kind: "drop", startBar: 0, bars: 2 }],
      tracks: [{
        id: "bass", role: "bass", gain: 0.3, bars: [bar, { ...bar, events: [] }],
        timbre: { waveform: "triangle", attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.1 },
      }],
      timeline: [0, 1].map(() => ({ chord: "I", style: "House", mode: "ionian", energy: 1, tension: 0, valence: 1, arousal: 1, motif: [] })),
    });
    expect(result.mix).toHaveLength(2);
    expect(result).toEqual({
      mix: result.mix,
      cps: 0.5,
      barCps: [0.5, 0.5],
      bars: 2,
      swing: 0.3,
      tracks: [{
        role: "bass", instrument: "triangle", gain: 0.3,
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.1 },
        bars: [
          { index: 0, notes: "[36@4 ~@12]", velocity: "[0.5@4 0@12]", cutoff: 900 },
          { index: 1, notes: "~", velocity: "0", cutoff: 900 },
        ],
      }],
    });
  });
});

const sixteenBars = compose({
  seed: "seek", bars: 16, volume: 0.7, styles: [{ at: 0, mix: { house: 1 } }], emotion: [{ at: 0, emotion: emotionPresets.energetic }],
});

describe("startingAt", () => {
  const compiled = compileMusicPlan(sixteenBars);

  it("starts the compiled plan at the requested bar", () => {
    const rotated = startingAt(compiled, 5);
    expect(rotated.bars).toBe(16);
    expect(rotated.cps).toBe(compiled.cps);
    compiled.tracks.forEach((track, index) => {
      if (!("bars" in track)) throw new Error("expected v2 tracks");
      const moved = rotated.tracks[index];
      if (!("bars" in moved)) throw new Error("expected v2 tracks");
      for (let bar = 0; bar < 16; bar++) expect(moved.bars[bar]).toEqual(track.bars[(bar + 5) % 16]);
      // Each bar keeps its plan index, so the live mix still reads that bar's values after a seek.
      expect(moved.bars[0].index).toBe(5);
    });
    expect(rotated.mix).toBe(compiled.mix);
  });

  it("wraps bars outside the plan", () => {
    expect(startingAt(compiled, -1)).toEqual(startingAt(compiled, 15));
    expect(startingAt(compiled, 21)).toEqual(startingAt(compiled, 5));
    expect(startingAt(compiled, 0)).toEqual(compiled);
  });

  it("leaves one-bar v1 plans unchanged", () => {
    const v1 = compileMusicPlan(plan);
    expect(startingAt(v1, 3)).toEqual(v1);
  });
});

describe("StrudelAudioEngine lifecycle", () => {
  it("initializes once, starts, stops, and replays", async () => {
    const audio = session();
    let loads = 0;
    const engine = new StrudelAudioEngine(async () => { loads++; return audio.runtime; });
    await engine.play(plan);
    expect(audio.playing()).toBe(true);
    await engine.stop();
    expect(audio.playing()).toBe(false);
    await engine.play(plan);
    expect(audio.playing()).toBe(true);
    expect(loads).toBe(1);
  });

  it("plays from the requested bar", async () => {
    const audio = session();
    const calls: [CompiledPlan, number][] = [];
    audio.runtime.start = async (compiled, fromBar) => { calls.push([compiled, fromBar]); };
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    await engine.play(sixteenBars, 21);
    expect(calls).toEqual([[startingAt(compileMusicPlan(sixteenBars), 5), 5]]);
  });

  it("plays a v1 plan from its only bar", async () => {
    const audio = session();
    const calls: number[] = [];
    audio.runtime.start = async (_compiled, fromBar) => { calls.push(fromBar); };
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    await engine.play(plan, 3);
    expect(calls).toEqual([0]);
  });

  it("rejects invalid input before loading audio", async () => {
    let loads = 0;
    const engine = new StrudelAudioEngine(async () => { loads++; return session().runtime; });
    await expect(engine.play({ ...plan, bpm: 0 })).rejects.toThrow();
    expect(loads).toBe(0);
  });

  it("does not start after Stop while initialization is pending", async () => {
    const audio = session();
    const loading = deferred<StrudelSession>();
    const engine = new StrudelAudioEngine(() => loading.promise);
    const pending = engine.play(plan);
    await engine.stop();
    loading.resolve(audio.runtime);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(audio.starts()).toBe(0);
  });

  it("stops a start that finishes after cancellation", async () => {
    const audio = session();
    const started = deferred<void>();
    const release = deferred<void>();
    const start = audio.runtime.start;
    audio.runtime.start = async (compiled, fromBar) => { started.resolve(); await release.promise; await start(compiled, fromBar); };
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    const pending = engine.play(plan);
    await started.promise;
    await engine.stop();
    release.resolve();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(audio.playing()).toBe(false);
  });

  it("cancels a start that is still loading as soon as a newer play arrives", async () => {
    const audio = session();
    const started = deferred<void>();
    const release = deferred<void>();
    const start = audio.runtime.start;
    let stops = 0;
    const stop = audio.runtime.stop;
    audio.runtime.stop = () => { stops++; stop(); };
    audio.runtime.start = async (compiled, fromBar) => { started.resolve(); await release.promise; await start(compiled, fromBar); };
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    const first = engine.play(plan).catch((error: unknown) => error);
    await started.promise;
    const before = stops;
    const second = engine.play(plan);
    // The session is told to stop before the first start finishes loading.
    expect(stops).toBe(before + 1);
    release.resolve();
    await expect(first).resolves.toMatchObject({ name: "AbortError" });
    audio.runtime.start = start;
    await second;
    expect(audio.playing()).toBe(true);
  });

  it("allows retry after initialization fails", async () => {
    const audio = session();
    let attempt = 0;
    const engine = new StrudelAudioEngine(async () => {
      if (++attempt === 1) throw new Error("Audio unavailable");
      return audio.runtime;
    });
    await expect(engine.play(plan)).rejects.toThrow("Audio unavailable");
    await engine.play(plan);
    expect(audio.playing()).toBe(true);
  });

  it("cleans up on start failure and permits another attempt", async () => {
    const audio = session();
    const start = audio.runtime.start;
    let attempt = 0;
    audio.runtime.start = async (compiled, fromBar) => {
      await start(compiled, fromBar);
      if (++attempt === 1) throw new Error("Scheduler failed");
    };
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    await expect(engine.play(plan)).rejects.toThrow("Scheduler failed");
    expect(audio.playing()).toBe(false);
    await engine.play(plan);
    expect(audio.playing()).toBe(true);
  });

  it("disposes playback and rejects later play requests", async () => {
    const audio = session();
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    await engine.play(plan);
    await engine.dispose();
    expect(audio.playing()).toBe(false);
    await expect(engine.play(plan)).rejects.toThrow(/disposed/i);
  });
  it("disposes an initialization that is still pending", async () => {
    const loading = deferred<StrudelSession>();
    const audio = session();
    let suspended = false;
    audio.runtime.suspend = async () => { suspended = true; };
    const engine = new StrudelAudioEngine(() => loading.promise);
    const initialized = engine.initialize();
    const disposed = engine.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));
    loading.resolve(audio.runtime);
    await Promise.all([initialized, disposed]);
    expect(suspended).toBe(true);
  });


  it("queues a continuation on the playing session and reports when it starts", async () => {
    const audio = session();
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    await engine.play(plan);
    await expect(engine.continueWith({ ...plan, bpm: 90 })).resolves.toBe(2.5);
    expect(audio.continued).toHaveLength(1);
    expect(audio.continued[0]!.cps).toBeCloseTo(90 / 240);
    expect(audio.starts()).toBe(1);
  });

  it("rejects a continuation when nothing is playing", async () => {
    const audio = session();
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    await expect(engine.continueWith(plan)).rejects.toThrow(/nothing is playing/i);
    await engine.play(plan);
    await engine.stop();
    await expect(engine.continueWith(plan)).rejects.toThrow(/nothing is playing/i);
  });

  it("cancels a continuation superseded by Stop before it reaches the session", async () => {
    const audio = session();
    const started = deferred<void>();
    const release = deferred<void>();
    const start = audio.runtime.start;
    audio.runtime.start = async (compiled, fromBar) => { started.resolve(); await release.promise; await start(compiled, fromBar); };
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    const playing = engine.play(plan).catch(() => {});
    await started.promise;
    const continuing = engine.continueWith(plan);
    void engine.stop();
    release.resolve();
    await expect(continuing).rejects.toMatchObject({ name: "AbortError" });
    await playing;
    expect(audio.continued).toHaveLength(0);
  });
});

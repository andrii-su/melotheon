import { describe, expect, it } from "vitest";
import { compileMusicPlan, StrudelAudioEngine, type StrudelSession } from "./strudel-audio-engine";
import type { MusicPlan } from "../../domain/music-plan";

const plan: MusicPlan = {
  version: 1, title: "Test", bpm: 120,
  tracks: [{ id: "lead", instrument: "sine", notes: [60, null, 64, 67], gain: 0.2 }],
};

function session() {
  let playing = false;
  let starts = 0;
  const runtime: StrudelSession = {
    resume: async () => {},
    start: async () => { playing = true; starts++; },
    stop: () => { playing = false; },
    suspend: async () => {},
  };
  return { runtime, playing: () => playing, starts: () => starts };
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
      tracks: [{ notes: "60 ~ 64 67", instrument: "sine", gain: 0.2 }],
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
    expect(result).toEqual({
      cps: 0.5,
      swing: 0.3,
      tracks: [{
        instrument: "triangle", gain: 0.3,
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.1 },
        bars: [
          { notes: "[36@4 ~@12]", velocity: "[0.5@4 0@12]", cutoff: 900 },
          { notes: "~", velocity: "0", cutoff: 900 },
        ],
      }],
    });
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
    audio.runtime.start = async (compiled) => { started.resolve(); await release.promise; await start(compiled); };
    const engine = new StrudelAudioEngine(async () => audio.runtime);
    const pending = engine.play(plan);
    await started.promise;
    await engine.stop();
    release.resolve();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(audio.playing()).toBe(false);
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
    audio.runtime.start = async (compiled) => {
      await start(compiled);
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

});

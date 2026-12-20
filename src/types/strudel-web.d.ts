// Narrow declarations for the @strudel/web 1.3 API used by this adapter.
// The package currently ships without TypeScript declarations.
declare module "@strudel/web" {
  interface Pattern {
    s(instrument: string): Pattern;
    gain(value: number): Pattern;
    velocity(value: number | string): Pattern;
    lpf(value: number | string | Pattern): Pattern;
    /** Superdough orbit (output bus with its own reverb and delay). */
    orbit(index: number): Pattern;
    // Live effect controls; a signal pattern is read at query time.
    postgain(value: Pattern): Pattern;
    room(value: Pattern): Pattern;
    roomsize(value: Pattern): Pattern;
    delay(value: Pattern): Pattern;
    delaytime(value: Pattern): Pattern;
    delayfeedback(value: Pattern): Pattern;
    distort(value: Pattern): Pattern;
    shape(value: Pattern): Pattern;
    crush(value: Pattern): Pattern;
    hpf(value: Pattern): Pattern;
    phaser(value: Pattern): Pattern;
    pan(value: Pattern): Pattern;
    attack(seconds: number): Pattern;
    decay(seconds: number): Pattern;
    sustain(level: number): Pattern;
    release(seconds: number): Pattern;
    /** Pitch envelope depth in semitones. */
    penv(value: number | string): Pattern;
    pattack(seconds: number): Pattern;
    pdecay(seconds: number): Pattern;
    psustain(level: number): Pattern;
    swingBy(amount: number, slices: number): Pattern;
    /** Sample or soundfont variant. */
    n(index: number): Pattern;
    /** Delay by a number of cycles. */
    late(cycles: number): Pattern;
    /** Keep events whose start passes the test (the start is a Fraction; use valueOf()). */
    filterWhen(test: (begin: { valueOf(): number }) => boolean): Pattern;
  }
  interface Repl {
    scheduler: {
      now(): number;
      /** Cycle where the last scheduler tick's query ended (Cyclist internals). */
      lastEnd?: number;
      /** Cycle where the last scheduler tick's query began (Cyclist internals). */
      lastBegin?: number;
    };
    setCps(cps: number): unknown;
    setPattern(pattern: Pattern, autostart: boolean): Promise<unknown>;
  }
  export function initStrudel(options?: { audioContext?: AudioContext }): Promise<Repl>;
  export function initAudio(): Promise<void>;
  export function note(notes: string): Pattern;
  export function stack(...patterns: Pattern[]): Pattern;
  /** Play patterns one per cycle (slowcat). */
  export function cat(...patterns: Pattern[]): Pattern;
  export function hush(): void;
  /** Trigger sounds by name from mini-notation (e.g. one-shot drum samples). */
  export function s(sounds: string): Pattern;
  /** Register the sample map in a strudel.json-style file. */
  export function samples(url: string): Promise<void>;
  /** A registered sound, with superdough's metadata (`type` "sample", "soundfont", "synth", …). */
  export function getSound(name: string): { data: { type?: string; samples?: unknown; fonts?: readonly string[] } } | undefined;
  /** Load (and cache) the sample buffer a hap value would play. */
  export function getSampleBuffer(value: { s: string; n?: number; note?: number }, bank: unknown): Promise<unknown>;
  export function getAudioContext(): AudioContext;
  /** A continuous pattern whose value `read` returns at query time (`undefined` leaves a control unset). */
  export function signal(read: () => number | undefined): Pattern;
  /** Superdough's output graph; `destinationGain` feeds the audio context's destination. */
  export function getSuperdoughAudioController(): { output: { destinationGain: GainNode } };
}

// Narrow declarations for @strudel/soundfonts 1.4 (General MIDI soundfonts).
declare module "@strudel/soundfonts" {
  /** Register every `gm_*` soundfont name; fonts load on first use. */
  export function registerSoundfonts(): void;
  /** Base URL the soundfont files (`<url>/<font>.js`) are fetched from. */
  export function setSoundfontUrl(url: string): void;
  /** Load (and cache) the soundfont zone for a pitch and return a ready source node. */
  export function getFontBufferSource(font: string, value: { note: number }, context: AudioContext): Promise<AudioScheduledSourceNode>;
}

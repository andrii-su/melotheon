// Narrow declarations for the @strudel/web 1.3 API used by this adapter.
// The package currently ships without TypeScript declarations.
declare module "@strudel/web" {
  interface Pattern {
    s(instrument: string): Pattern;
    gain(value: number): Pattern;
    velocity(value: number | string): Pattern;
    lpf(value: number | string): Pattern;
    attack(seconds: number): Pattern;
    decay(seconds: number): Pattern;
    sustain(level: number): Pattern;
    release(seconds: number): Pattern;
    swingBy(amount: number, slices: number): Pattern;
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
  export function setAudioContext(context: AudioContext): void;
  export function note(notes: string): Pattern;
  export function stack(...patterns: Pattern[]): Pattern;
  /** Play patterns one per cycle (slowcat). */
  export function cat(...patterns: Pattern[]): Pattern;
  export function hush(): void;
}

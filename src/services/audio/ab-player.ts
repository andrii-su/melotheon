/**
 * Play a draft and its render in sync and switch between them without losing
 * the position: both run from the same start time, and the switch only moves
 * gain from one to the other. Browser only; uses its own AudioContext, apart
 * from the Strudel session.
 */

/** Which track is heard: A is the draft, B the render. */
export type AbSide = "a" | "b";

/** How long a switch crossfades, so it does not click. */
const FADE_SECONDS = 0.015;

export class AbPlayer {
  private context: AudioContext | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private gains: Partial<Record<AbSide, GainNode>> = {};
  private startedAt = 0;
  private offset = 0;
  private current: AbSide = "a";
  private buffers: Partial<Record<AbSide, AudioBuffer>> = {};
  /** Increases on every play, pause and load, so a play still waiting for the context can tell it was superseded. */
  private generation = 0;
  /** Called when playback reaches the end of the longer track. */
  onEnded: (() => void) | null = null;

  /** Whether the tracks are playing. */
  get playing(): boolean {
    return this.sources.length > 0;
  }

  /** The side being heard. */
  get side(): AbSide {
    return this.current;
  }

  /** Length of the longer track in seconds (0 with none). */
  get duration(): number {
    return Math.max(0, ...Object.values(this.buffers).map((buffer) => buffer.duration));
  }

  /** Playback position in seconds. */
  get position(): number {
    if (!this.playing || !this.context) return this.offset;
    return Math.min(this.duration, this.offset + this.context.currentTime - this.startedAt);
  }

  /** Set the tracks; playback stops and returns to the start when they change. */
  load(buffers: Partial<Record<AbSide, AudioBuffer>>): void {
    this.generation++;
    this.stopSources();
    this.buffers = buffers;
    this.offset = 0;
    if (!buffers[this.current]) this.current = buffers.a ? "a" : "b";
  }

  /** Start playing from the current position (or `from` seconds). */
  async play(from = this.position): Promise<void> {
    const generation = ++this.generation;
    this.context ??= new AudioContext();
    await this.context.resume();
    // A newer play, pause or load won while the context resumed (a double click, a dragged slider).
    if (generation !== this.generation) return;
    this.stopSources();
    const context = this.context;
    this.offset = from >= this.duration ? 0 : Math.max(0, from);
    const when = context.currentTime + 0.05;
    for (const side of ["a", "b"] as const) {
      const buffer = this.buffers[side];
      if (!buffer) continue;
      const gain = new GainNode(context, { gain: side === this.current ? 1 : 0 });
      gain.connect(context.destination);
      const source = new AudioBufferSourceNode(context, { buffer });
      source.connect(gain);
      if (this.offset < buffer.duration) source.start(when, this.offset);
      this.gains[side] = gain;
      this.sources.push(source);
    }
    this.startedAt = when;
    const longest = this.sources.reduce<AudioBufferSourceNode | null>(
      (best, source) => !best || (source.buffer?.duration ?? 0) > (best.buffer?.duration ?? 0) ? source : best, null);
    if (longest) longest.onended = () => {
      if (!this.sources.includes(longest)) return;
      this.stopSources();
      this.offset = 0;
      this.onEnded?.();
    };
  }

  /** Stop and keep the position. */
  pause(): void {
    this.generation++;
    const position = this.position;
    this.stopSources();
    this.offset = position;
  }

  /** Jump to `seconds`, playing on if it was playing. */
  async seek(seconds: number): Promise<void> {
    const clamped = Math.min(Math.max(0, seconds), this.duration);
    if (this.playing) await this.play(clamped);
    else this.offset = clamped;
  }

  /** Hear `side` from the same position. */
  switchTo(side: AbSide): void {
    this.current = side;
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const [name, gain] of Object.entries(this.gains) as [AbSide, GainNode][]) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(name === side ? 1 : 0, now + FADE_SECONDS);
    }
  }

  private stopSources(): void {
    for (const source of this.sources) {
      source.onended = null;
      try { source.stop(); } catch { /* never started: the offset was past its end */ }
      source.disconnect();
    }
    Object.values(this.gains).forEach((gain) => gain.disconnect());
    this.sources = [];
    this.gains = {};
  }
}

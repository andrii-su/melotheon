/** Timed note events shared by every generator and the renderer. */

/** A note or chord within one bar of the sixteen-step grid. */
export interface NoteEvent {
  /** Onset step, 0–15. */
  readonly step: number;
  /** Duration in steps, at least 1; the event ends by the end of its bar. */
  readonly length: number;
  /** MIDI pitches sounding together (one for a melody note, several for a chord). */
  readonly pitches: readonly number[];
  /** 0–1 loudness relative to the track gain. */
  readonly velocity: number;
  /** Play the event as this many equal hits within its span (hi-hat rolls). */
  readonly roll?: 2 | 3 | 4;
  /** Semitones away from its pitch the note starts, sliding to the pitch (808 glides). */
  readonly glide?: number;
}

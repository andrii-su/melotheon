import { z } from "zod";
import { MusicPlanSchema } from "../../domain/music-plan";
import { MixerOverridesSchema } from "../../engine/effects";

// Fixed millisecond precision (the `Date.prototype.toISOString` format) makes
// string order equal to time order; sorting and history trimming rely on it.
const TimestampSchema = z.iso.datetime({ precision: 3 });
const RecordIdSchema = z.string().trim().min(1).max(80);

export const PresetSchema = z.strictObject({
  id: RecordIdSchema,
  name: z.string().trim().min(1).max(120),
  plan: MusicPlanSchema,
  /** Per-instrument mixer changes; absent only in records written before mixers existed. */
  mixer: MixerOverridesSchema.optional(),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
});

export const HistoryEntrySchema = z.strictObject({
  id: RecordIdSchema,
  prompt: z.string().max(4000),
  plan: MusicPlanSchema,
  createdAt: TimestampSchema,
});

export type Preset = z.infer<typeof PresetSchema>;
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

/** The most recent generations kept; older entries are removed on append. */
export const HISTORY_LIMIT = 200;

/**
 * Why a library operation failed.
 *
 * - `unavailable`: the browser offers no usable IndexedDB (disabled, private mode).
 * - `blocked`: another tab holds an older database version open; close it and retry.
 * - `newer-version`: the stored database comes from a newer app version.
 * - `quota`: the origin's storage quota is exhausted.
 * - `invalid`: the record passed to a write does not satisfy its schema.
 * - `failed`: any other storage failure; see `cause`.
 */
export type LibraryErrorKind = "unavailable" | "blocked" | "newer-version" | "quota" | "invalid" | "failed";

/** The only error type `MusicLibrary` methods reject with. */
export class LibraryError extends Error {
  readonly kind: LibraryErrorKind;

  constructor(kind: LibraryErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "LibraryError";
    this.kind = kind;
  }
}

/**
 * Local presets and generation history.
 *
 * Writes resolve only after the data is committed. Every method rejects with
 * a `LibraryError`. Stored records that no longer satisfy their schema are
 * left out of list results, not thrown.
 */
export interface MusicLibrary {
  /** Presets, most recently updated first. */
  listPresets(): Promise<Preset[]>;
  /** Insert the preset, or replace the one with the same `id`. */
  savePreset(preset: Preset): Promise<void>;
  /** Delete the preset; a missing `id` is not an error. */
  deletePreset(id: string): Promise<void>;
  /** History entries, newest first; at most `HISTORY_LIMIT`. */
  listHistory(): Promise<HistoryEntry[]>;
  /**
   * Add an entry and drop the oldest ones beyond `HISTORY_LIMIT`. An entry older
   * than a full history is itself the oldest, so it is not kept.
   */
  appendHistory(entry: HistoryEntry): Promise<void>;
  clearHistory(): Promise<void>;
}

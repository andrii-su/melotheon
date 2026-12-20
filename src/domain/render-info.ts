/**
 * What a model-rendered track was made with: an optional JSON file beside the
 * audio (same name, `.json`). The local render engine will write it; for
 * imported files it is optional, and unknown fields are ignored so files from
 * other tools still load.
 */
import { z } from "zod";

const SettingValueSchema = z.union([z.string().max(400), z.number(), z.boolean()]);

/** Validates a render's sidecar JSON. */
export const RenderInfoSchema = z.object({
  /** Model or engine, e.g. "ACE-Step 1.5 turbo q8 (audio.cpp)". */
  model: z.string().max(200).optional(),
  /** The render preset, e.g. "Close to draft". */
  preset: z.string().max(120).optional(),
  /** The text prompt sent with the draft. */
  prompt: z.string().max(4000).optional(),
  seed: z.union([z.number(), z.string().max(120)]).optional(),
  /** Any other engine options, by name. */
  settings: z.record(z.string().max(80), SettingValueSchema).optional(),
  /** Similarity the engine measured, if any (same measures as `services/audio/similarity`). */
  similarity: z.object({
    rhythm: z.number().optional(), harmony: z.number().optional(), key: z.number().optional(), beat: z.number().optional(),
  }).optional(),
  /** The draft it was made from. */
  draft: z.object({ title: z.string().max(120).optional(), seed: z.string().max(120).optional(), bpm: z.number().optional() }).optional(),
  createdAt: z.string().max(40).optional(),
});
/** A render's settings and measurements, as far as known. */
export type RenderInfo = z.infer<typeof RenderInfoSchema>;

/** Parse sidecar JSON text, or explain why it is not valid render info. */
export function parseRenderInfo(text: string): { info: RenderInfo } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "The settings file is not valid JSON." };
  }
  const parsed = RenderInfoSchema.safeParse(data);
  return parsed.success ? { info: parsed.data } : { error: `The settings file does not match the render format: ${parsed.error.issues[0]?.message ?? "invalid"}.` };
}

/** The sidecar file name for an audio file: same base name, `.json`. */
export function sidecarName(audioName: string): string {
  return `${audioName.replace(/\.[^./\\]+$/, "")}.json`;
}

/**
 * The settings file to save beside an exported render, so importing both
 * files later shows the same model, prompt, seed and similarity. A similarity
 * measured in the app replaces the one in `info`. Null when there is nothing
 * to save.
 */
export function renderSidecar(audioName: string, info: RenderInfo | null, measured: RenderInfo["similarity"] | null): { name: string; text: string } | null {
  const merged: RenderInfo = { ...info, ...(measured ? { similarity: measured } : {}) };
  if (Object.keys(merged).length === 0) return null;
  return { name: sidecarName(audioName), text: `${JSON.stringify(RenderInfoSchema.parse(merged), null, 2)}\n` };
}

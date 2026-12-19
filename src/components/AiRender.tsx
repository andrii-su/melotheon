import { useEffect, useRef, useState } from "react";
import type { MusicPlanV2 } from "../domain/music-plan";
import { parseRenderInfo, type RenderInfo } from "../domain/render-info";
import { renderPrompt } from "../domain/render-prompt";
import { bufferChannels, decodeAudioFile, toSampleRate } from "../services/audio/audio-files";
import { encodeWav } from "../services/audio/wav";
import type { RestyleProgress, RestyleProvider, RestyleStatus } from "../services/models/model-provider";
import { useCompareStore } from "../state/compare-store";

/** audio.cpp reads 48 kHz input (it resamples only when built with libsoxr). */
const ENGINE_RATE = 48_000;

interface AiRenderProps {
  /** The composed plan, for the prompt. */
  plan: MusicPlanV2 | null;
  provider: RestyleProvider;
  /** The engine's last known status; undefined while the first check runs. */
  status: RestyleStatus | undefined;
  /** True while the draft is being recorded. */
  busy: boolean;
}

function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)} min ${String(whole % 60).padStart(2, "0")} s`;
}

function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "draft";
}

/**
 * Render the recorded draft with the local engine: preset, prompt (built from
 * the genre path and mood, editable) and seed; progress with ETA and cancel.
 * The result becomes track B, so A/B, similarity and download apply to it.
 */
export function AiRender({ plan, provider, status, busy }: AiRenderProps) {
  const { draft, setRender, setRendering } = useCompareStore();
  const presets = Object.entries(status?.presets ?? {});
  const [preset, setPreset] = useState("close");
  // Describe the recorded take; before there is one, the composition.
  const source = draft?.plan ?? plan;
  const suggested = source ? renderPrompt(source) : "";
  const [prompt, setPrompt] = useState(suggested);
  const [edited, setEdited] = useState(false);
  const [seed, setSeed] = useState(42);
  const [job, setJob] = useState<{ abort: AbortController; progress: RestyleProgress | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);

  // Follow the composition until the user edits the prompt.
  useEffect(() => { if (!edited) setPrompt(suggested); }, [suggested, edited]);
  useEffect(() => () => running.current?.abort(), []);

  const ready = status?.ready === true;
  const blocked = !ready ? (status ? `${status.hint ?? "The local render engine is not ready."}${status.fix ? ` Fix: ${status.fix}` : ""}` : "Looking for the local render engine…")
    : !draft ? "Record the draft first; the render starts from it."
    : !prompt.trim() ? "Write a prompt."
    : null;

  async function start() {
    if (!draft || blocked) return;
    const abort = new AbortController();
    running.current = abort;
    setJob({ abort, progress: null });
    setRendering(true);
    setMessage(null);
    try {
      const input = await toSampleRate(draft.audio, ENGINE_RATE);
      const wav = new Blob([encodeWav(bufferChannels(input), ENGINE_RATE)], { type: "audio/wav" });
      const result = await provider.restyle(wav, {
        preset, prompt: prompt.trim(), seed, bpm: draft.bpm, durationSeconds: draft.audio.duration, signal: abort.signal,
        onProgress: (progress) => setJob({ abort, progress }),
      });
      const presetLabel = status?.presets[preset] ?? preset;
      const file = new File([result.audio], `${slug(draft.title)}-${slug(presetLabel)}-${seed}.wav`, { type: "audio/wav" });
      const parsed = result.info === null ? null : parseRenderInfo(JSON.stringify(result.info));
      const info: RenderInfo = { ...(parsed && "info" in parsed ? parsed.info : {}), draft: { title: draft.title, bpm: draft.bpm } };
      const audio = await decodeAudioFile(file);
      if (abort.signal.aborted) return;
      // Recording is locked during a render, but never pair a render with a draft it was not made from.
      if (useCompareStore.getState().draft !== draft) {
        setMessage("The draft changed during the render; render again.");
        return;
      }
      setRender({ audio, file, info });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setMessage(error instanceof Error ? error.message : "The render failed.");
      }
    } finally {
      running.current = null;
      setRendering(false);
      setJob(null);
    }
  }

  return (
    <div className="ai-render" role="group" aria-labelledby="ai-render-title">
      <h4 id="ai-render-title">AI render</h4>
      <div className="segmented" role="radiogroup" aria-label="Render preset">
        {(presets.length > 0 ? presets : [["close", "Close to draft"], ["freer", "Freer"]]).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={preset === id} className={preset === id ? "" : "secondary"}
            disabled={Boolean(job)} onClick={() => setPreset(id)}>{label}</button>
        ))}
      </div>
      <div className="ai-render-prompt">
        <span>
          <label htmlFor="ai-render-prompt">Prompt</label>
          {edited && <button type="button" className="text-button" onClick={() => setEdited(false)}>↺ from the draft</button>}
        </span>
        <textarea id="ai-render-prompt" rows={2} value={prompt} maxLength={2000} disabled={Boolean(job)}
          onChange={(event) => { setPrompt(event.target.value); setEdited(true); }} />
      </div>
      <div className="ai-render-row">
        <label className="ai-render-seed">
          <span>Seed</span>
          <input type="number" min={0} max={2 ** 31 - 1} value={seed} disabled={Boolean(job)}
            onChange={(event) => setSeed(Math.max(0, Math.min(2 ** 31 - 1, Math.trunc(Number(event.target.value) || 0))))} />
        </label>
        {job ? (
          <>
            <progress max={1} value={job.progress?.fraction ?? 0} aria-label="Render progress" />
            <span className="compare-progress" role="status">
              {job.progress ? `${Math.round(job.progress.fraction * 100)}% · about ${formatSeconds(job.progress.etaSeconds)} left` : "Sending the draft…"}
            </span>
            <button type="button" className="chip-button" onClick={() => job.abort.abort()}>Cancel</button>
          </>
        ) : (
          <button type="button" disabled={Boolean(blocked) || busy} onClick={() => void start()}>AI render</button>
        )}
      </div>
      {!job && blocked && <p className="control-hint">{blocked}</p>}
      {message && <p className="selection-error" role="alert">{message}</p>}
    </div>
  );
}

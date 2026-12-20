import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { MusicPlanV2 } from "../domain/music-plan";
import { planSeconds } from "../domain/tempo";
import type { RestyleProvider, RestyleStatus } from "../services/models/model-provider";
import { AiRender } from "./AiRender";
import { parseRenderInfo, renderSidecar, type RenderInfo } from "../domain/render-info";
import { AbPlayer, type AbSide } from "../services/audio/ab-player";
import { analysisSamples, bufferChannels, decodeAudioFile, isAudioFile, recordedToBuffer } from "../services/audio/audio-files";
import { recordDraft } from "../services/audio/draft-recorder";
import { player as livePlayer } from "../services/audio/player";
import { measureSimilarity } from "../services/audio/measure-similarity";
import { mixDown, type Similarity } from "../services/audio/similarity";
import { encodeWav } from "../services/audio/wav";
import { waveformPath, waveformPeaks } from "../services/audio/waveform";
import { useCompareStore } from "../state/compare-store";
import { usePlayerStore } from "../state/player-store";
import { useStudioStore } from "../state/studio-store";

interface RenderCompareProps {
  /** The composed plan; "Record draft" plays and records one pass of it. */
  plan: MusicPlanV2 | null;
  /** The local render engine, for the AI render controls under track B. */
  renderEngine: { provider: RestyleProvider; status: RestyleStatus | undefined };
}

/** Seconds of each track the similarity measures, to keep it quick on long tracks. */
const MEASURE_SECONDS = 120;
const WAVE_WIDTH = 600;
const WAVE_HEIGHT = 64;

function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "draft";
}

interface WaveformProps {
  buffer: AudioBuffer;
  label: string;
  /** Shared A/B position in seconds; the playhead hides past this track's end. */
  position: number;
  /** Seek both tracks to `seconds`. */
  onSeek: (seconds: number) => void;
}

function Waveform({ buffer, label, position, onSeek }: WaveformProps) {
  const progress = position <= buffer.duration ? position / buffer.duration : null;
  const path = useMemo(() => waveformPath(waveformPeaks(mixDown(bufferChannels(buffer)), WAVE_WIDTH / 2), WAVE_WIDTH, WAVE_HEIGHT), [buffer]);
  return (
    <svg className="waveform" viewBox={`0 0 ${WAVE_WIDTH} ${WAVE_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        onSeek(((event.clientX - box.left) / box.width) * buffer.duration);
      }}>
      <path d={path} />
      {progress !== null && <rect x={progress * WAVE_WIDTH} y="0" width="2" height={WAVE_HEIGHT} className="waveform-head" />}
    </svg>
  );
}

const similarityLabels: readonly [keyof Similarity, string, string][] = [
  ["rhythm", "Rhythm", "Notes land at the same times (onset correlation)"],
  ["harmony", "Harmony", "Same pitch classes at the same moments"],
  ["key", "Key", "Same overall key and chords"],
  ["beat", "Beat", "The draft's tempo is the render's main pulse"],
];

function InfoList({ info }: { info: RenderInfo }) {
  const rows: [string, string][] = [
    ...(info.model ? [["Model", info.model] as [string, string]] : []),
    ...(info.preset ? [["Preset", info.preset] as [string, string]] : []),
    ...(info.prompt ? [["Prompt", info.prompt] as [string, string]] : []),
    ...(info.seed !== undefined ? [["Seed", String(info.seed)] as [string, string]] : []),
    ...Object.entries(info.settings ?? {}).map(([name, value]): [string, string] => [name, String(value)]),
  ];
  if (rows.length === 0) return null;
  return (
    <dl className="render-info">
      {rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

/**
 * Compare a model render with its draft: record the draft (and download it),
 * import the render with its settings, switch between them with A/B at the
 * same position, and see how closely the render follows the draft.
 */
export function RenderCompare({ plan, renderEngine }: RenderCompareProps) {
  const { draft, render, similarity, rendering, setDraft, setRender, setRenderInfo, setSimilarity } = useCompareStore();
  const endless = useStudioStore((state) => state.endless);
  const [recording, setRecording] = useState<{ progress: number; abort: AbortController } | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const ab = useRef<AbPlayer | null>(null);
  ab.current ??= new AbPlayer();
  const [playing, setPlaying] = useState(false);
  const [side, setSide] = useState<AbSide>("a");
  const [position, setPosition] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const recordingAbort = useRef<AbortController | null>(null);
  const draftAudio = draft?.audio;
  const renderAudio = render?.audio;

  // Keyed on the audio, so settings arriving after the render do not restart playback.
  useEffect(() => {
    const player = ab.current!;
    player.load({ ...(draftAudio ? { a: draftAudio } : {}), ...(renderAudio ? { b: renderAudio } : {}) });
    player.onEnded = () => { setPlaying(false); setPosition(0); };
    setPlaying(false);
    setPosition(0);
    setSide(player.side);
  }, [draftAudio, renderAudio]);

  useEffect(() => () => {
    ab.current?.pause();
    recordingAbort.current?.abort();
  }, []);

  // A file dropped beside the drop zone would make the browser open it and leave the app.
  useEffect(() => {
    const keep = (event: globalThis.DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    window.addEventListener("dragover", keep);
    window.addEventListener("drop", keep);
    return () => {
      window.removeEventListener("dragover", keep);
      window.removeEventListener("drop", keep);
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => { setPosition(ab.current!.position); frame = requestAnimationFrame(tick); };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const draftBpm = draft?.bpm;
  useEffect(() => {
    if (!draftAudio || !renderAudio || draftBpm === undefined || similarity) return;
    const abort = new AbortController();
    setMeasuring(true);
    (async () => {
      try {
        const [a, b] = await Promise.all([analysisSamples(draftAudio, MEASURE_SECONDS), analysisSamples(renderAudio, MEASURE_SECONDS)]);
        // Copies: the worker takes ownership of what it is sent.
        const result = await measureSimilarity({ draft: a.slice(), render: b.slice(), bpm: draftBpm }, abort.signal);
        if (!abort.signal.aborted) setSimilarity(result);
      } catch (error) {
        if (!abort.signal.aborted) setMessage(error instanceof Error ? error.message : "The tracks could not be compared.");
      } finally {
        if (!abort.signal.aborted) setMeasuring(false);
      }
    })();
    return () => { abort.abort(); setMeasuring(false); };
  }, [draftAudio, renderAudio, draftBpm, similarity, setSimilarity]);

  async function record() {
    if (!plan) return;
    ab.current!.pause();
    setPlaying(false);
    const abort = new AbortController();
    recordingAbort.current = abort;
    setRecording({ progress: 0, abort });
    setMessage(null);
    try {
      const audio = await recordDraft(plan, { signal: abort.signal, onProgress: (progress) => setRecording({ progress, abort }) });
      setDraft({ audio: recordedToBuffer(audio), title: plan.title, bpm: plan.bpm, plan });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setMessage(error instanceof Error ? error.message : "The draft could not be recorded.");
      }
    } finally {
      recordingAbort.current = null;
      setRecording(null);
    }
  }

  async function importFiles(files: readonly File[]) {
    setMessage(null);
    const audio = files.find(isAudioFile);
    const sidecar = files.find((file) => file.name.toLowerCase().endsWith(".json"));
    const unknown = files.filter((file) => file !== audio && file !== sidecar);
    let info: RenderInfo | null = null;
    const notes: string[] = unknown.length > 0 ? [`Skipped ${unknown.map((file) => file.name).join(", ")}: not WAV, MP3, FLAC or JSON.`] : [];
    if (sidecar) {
      const parsed = parseRenderInfo(await sidecar.text());
      if ("info" in parsed) info = parsed.info; else notes.push(parsed.error);
    }
    if (audio) {
      try {
        setRender({ audio: await decodeAudioFile(audio), file: audio, info });
      } catch (error) {
        notes.push(error instanceof Error ? error.message : `${audio.name} could not be decoded.`);
      }
    } else if (info) {
      if (render) setRenderInfo(info); else notes.push("Import the rendered audio first; its settings file can come with it or after it.");
    }
    if (!audio && !sidecar && unknown.length === 0) notes.push("No file was chosen.");
    setMessage(notes.length > 0 ? notes.join(" ") : null);
  }

  async function togglePlay() {
    const player = ab.current!;
    if (player.playing) {
      player.pause();
      setPlaying(false);
      setPosition(player.position);
      return;
    }
    // One thing plays at a time: the live draft stops while A/B plays.
    if (usePlayerStore.getState().status === "playing") await livePlayer.stop();
    await player.play();
    // A newer load or pause may have overtaken this play.
    setPlaying(player.playing);
  }

  function choose(next: AbSide) {
    ab.current!.switchTo(next);
    setSide(next);
  }

  function seek(seconds: number) {
    const player = ab.current!;
    void player.seek(seconds).then(() => setPosition(player.position));
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    if (rendering) {
      setMessage("Wait for the AI render to finish, or cancel it, before importing.");
      return;
    }
    void importFiles([...event.dataTransfer.files]);
  }

  const duration = ab.current.duration;
  const shown = similarity ?? render?.info?.similarity ?? null;
  const reported = !similarity && Boolean(render?.info?.similarity);
  const sidecar = render ? renderSidecar(render.file.name, render.info, similarity) : null;
  return (
    <section className="panel" aria-labelledby="compare-title">
      <p className="eyebrow">07 / Compare</p>
      <h2 id="compare-title">Draft and render</h2>
      <p className="control-hint">
        Record the draft, then render it with the local AI engine or import what a model rendered from it (WAV, MP3 or FLAC, with its .json settings if you have them).
        A/B switches between them at the same moment.
      </p>
      <div className="compare-tracks">
        <article className="compare-track" aria-labelledby="compare-draft-title">
          <h3 id="compare-draft-title">A · Draft</h3>
          {draft ? (
            <>
              <p className="compare-meta">{draft.title} · {formatTime(draft.audio.duration)}</p>
              <Waveform buffer={draft.audio} label={`Draft waveform, ${formatTime(draft.audio.duration)}`}
                position={position} onSeek={seek} />
            </>
          ) : <p className="compare-meta">Not recorded yet.</p>}
          <div className="compare-actions">
            {recording ? (
              <>
                <span className="compare-progress" role="status">Recording… {Math.round(recording.progress * 100)}%</span>
                <button type="button" className="chip-button" onClick={() => recording.abort.abort()}>Cancel</button>
              </>
            ) : (
              <button type="button" className="chip-button" disabled={!plan || endless || rendering} onClick={() => void record()}>
                {draft ? "Record again" : "Record draft"}
              </button>
            )}
            {draft && !recording && (
              <button type="button" className="chip-button" onClick={() => download(
                new Blob([encodeWav(bufferChannels(draft.audio), draft.audio.sampleRate)], { type: "audio/wav" }),
                `${fileSlug(draft.title)}-draft.wav`,
              )}>Download WAV</button>
            )}
          </div>
          {endless && <p className="control-hint">Turn off endless mode to record one pass of the draft.</p>}
          {!recording && plan && !endless && (
            <p className="control-hint">Plays the whole draft once in real time ({formatTime(planSeconds(plan))}).</p>
          )}
        </article>
        <article className={dragging ? "compare-track dropzone dragging" : "compare-track dropzone"} aria-labelledby="compare-render-title"
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
          <h3 id="compare-render-title">B · Render</h3>
          {render ? (
            <>
              <p className="compare-meta">{render.file.name} · {formatTime(render.audio.duration)}</p>
              <Waveform buffer={render.audio} label={`Render waveform, ${formatTime(render.audio.duration)}`}
                position={position} onSeek={seek} />
              {render.info && <InfoList info={render.info} />}
            </>
          ) : <p className="compare-meta">Drop a WAV, MP3 or FLAC here (and its .json), or choose files.</p>}
          <div className="compare-actions">
            <button type="button" className="chip-button" disabled={rendering} onClick={() => fileInput.current?.click()}>Choose files</button>
            <input ref={fileInput} type="file" hidden multiple accept=".wav,.mp3,.flac,.json,audio/wav,audio/mpeg,audio/flac,application/json"
              aria-label="Import a rendered track" onChange={(event) => {
                void importFiles([...(event.target.files ?? [])]);
                event.target.value = "";
              }} />
            {render && <button type="button" className="chip-button" onClick={() => download(render.file, render.file.name)}>Download audio</button>}
            {sidecar && (
              <button type="button" className="chip-button" title="Model, prompt, seed and similarity; import it with the audio to see them again"
                onClick={() => download(new Blob([sidecar.text], { type: "application/json" }), sidecar.name)}>Download settings</button>
            )}
          </div>
          <AiRender plan={plan} provider={renderEngine.provider} status={renderEngine.status} busy={Boolean(recording)} />
        </article>
      </div>
      {message && <p className="selection-error" role="alert">{message}</p>}
      {(draft || render) && (
        <div className="ab-controls" role="group" aria-label="A/B playback">
          <button type="button" disabled={Boolean(recording)} onClick={() => void togglePlay()}>{playing ? "Pause" : "Play"}</button>
          <div className="ab-switch" role="group" aria-label="Which track to hear">
            <button type="button" className="chip-button" aria-pressed={side === "a"} disabled={!draft} onClick={() => choose("a")}>A · Draft</button>
            <button type="button" className="chip-button" aria-pressed={side === "b"} disabled={!render} onClick={() => choose("b")}>B · Render</button>
          </div>
          <input type="range" aria-label="Position" min={0} max={Math.max(1, Math.round(duration * 10))} value={Math.round(position * 10)}
            disabled={Boolean(recording)} onChange={(event) => seek(Number(event.target.value) / 10)} />
          <span className="ab-time">{formatTime(position)} / {formatTime(duration)}</span>
        </div>
      )}
      {measuring && <p className="control-hint" role="status">Measuring similarity…</p>}
      {shown && (
        <>
          <dl className="similarity" aria-label={reported ? "Similarity reported by the render engine" : "Similarity to the draft"}>
            {similarityLabels.map(([key, label, hint]) => shown[key] === undefined ? null : (
              <div key={key} title={hint}><dt>{label}</dt><dd>{Math.round(shown[key]! * 100)}%</dd></div>
            ))}
          </dl>
          <p className="control-hint">
            {reported ? "Reported by the render engine. " : `Measured on up to the first ${MEASURE_SECONDS / 60} minutes. `}
            Identical audio scores 100%; in our tests unrelated music scored about 1–8% on rhythm and 53–59% on harmony.
          </p>
        </>
      )}
    </section>
  );
}

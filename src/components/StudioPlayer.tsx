import { useEffect, useState } from "react";
import { tempoLabel } from "../domain/tempo";
import type { MusicPlanV2 } from "../domain/music-plan";
import { flowAt } from "../engine/flow";
import { player } from "../services/audio/player";
import { preloadStrudel } from "../services/audio/strudel-audio-engine";
import { usePlayerStore } from "../state/player-store";
import { seekTarget } from "../state/seek";
import { useStudioStore } from "../state/studio-store";

interface StudioPlayerProps {
  plan: MusicPlanV2 | null;
  error: string | null;
  currentBar: number | null;
}

const LOAD_ERROR = "Unable to load the audio engine. Please retry.";

/** Play/Stop for the composed plan; changed settings can be applied while playing. */
export function StudioPlayer({ plan, error, currentBar }: StudioPlayerProps) {
  const { status, error: playError, plan: activePlan } = usePlayerStore();
  const { endless, cycle, setEndless, seedLocked, setSeedLocked, seedPlay } = useStudioStore();
  /** The seed a Play is waiting for: the plan is recomposed from it, then played. */
  const [pendingSeed, setPendingSeed] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const changed = plan !== null && plan !== activePlan;

  const load = () => {
    setLoadError(null);
    void preloadStrudel().then(() => setReady(true)).catch(() => setLoadError(LOAD_ERROR));
  };

  useEffect(() => {
    let mounted = true;
    void preloadStrudel().then(() => { if (mounted) setReady(true); }).catch(() => { if (mounted) setLoadError(LOAD_ERROR); });
    const stop = () => { void player.stop(); };
    window.addEventListener("pagehide", stop);
    return () => {
      mounted = false;
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, []);

  useEffect(() => {
    if (pendingSeed === null) return;
    if (plan?.seed === pendingSeed) {
      setPendingSeed(null);
      void player.play(plan);
    } else if (error) {
      setPendingSeed(null);
    }
  }, [plan, pendingSeed, error]);

  /** Play from a stop: a new riff unless locked. "Apply & replay" keeps the seed, so it plays exactly the edited settings. */
  const play = () => {
    if (!plan) return;
    if (status === "playing") return void player.play(plan);
    const seed = seedPlay();
    if (seed === plan.seed) void player.play(plan);
    else setPendingSeed(seed);
  };

  const seekable = status === "playing" && activePlan?.version === 2 && currentBar !== null;
  const section = activePlan?.version === 2 && currentBar !== null
    ? activePlan.sections.find((entry) => currentBar < entry.startBar + entry.bars)
    : undefined;

  return (
    <section className="demo-player" aria-labelledby="player-title">
      <p className="eyebrow">Listen</p>
      <h2 id="player-title">{plan?.title ?? "Nothing to play yet"}</h2>
      {plan && <p>{tempoLabel(plan)} · {plan.key} · {plan.bars} bars · {plan.tracks.length} instruments · {endless ? "evolves at the end" : "loops at the end"}</p>}
      <label className="toggle">
        <input type="checkbox" checked={endless} onChange={(event) => setEndless(event.target.checked)} />
        Evolve endlessly{endless && cycle > 0 ? ` · cycle ${cycle + 1} · chapter ${flowAt(cycle).chapter + 1}, ${flowAt(cycle).phase}` : ""}
      </label>
      <div className="transport">
        <button onClick={play}
          disabled={!ready || !plan || pendingSeed !== null || status === "loading" || (status === "playing" && !changed)}>
          {!ready ? "Loading engine…" : status === "loading" ? "Starting…" : status === "playing" ? (changed ? "Apply & replay" : "Playing") : "Play"}
        </button>
        <button className="secondary" onClick={() => void player.stop()} disabled={status !== "loading" && status !== "playing" && status !== "error"}>
          Stop
        </button>
        {loadError && <button className="secondary" onClick={load}>Retry loading</button>}
      </div>
      <label className="toggle">
        <input type="checkbox" checked={seedLocked} onChange={(event) => setSeedLocked(event.target.checked)} />
        Keep this riff{seedLocked ? "" : " (each Play makes a new one)"}
      </label>
      <div className="transport seek-controls">
        {([-8, 8] as const).map((delta) => (
          <button key={delta} className="secondary" aria-label={delta < 0 ? "Back 8 bars" : "Forward 8 bars"}
            disabled={!seekable} onClick={() => {
              if (activePlan?.version === 2 && currentBar !== null) void player.seek(seekTarget(currentBar, delta, activePlan.bars, endless));
            }}>
            {delta < 0 ? "−8 bars" : "+8 bars"}
          </button>
        ))}
      </div>
      {status === "playing" && currentBar !== null && (
        <p className="now-playing">Bar {currentBar + 1}{section ? ` · ${section.kind}` : ""}</p>
      )}
      {status === "playing" && changed && <p className="pending-changes">Your new settings are ready to apply.</p>}
      {error && <p className="selection-error">{error}</p>}
      <p className="player-status" role="status" aria-live="polite">Player: {status}</p>
      {(playError || loadError) && <p className="player-error" role="alert">{playError || loadError}</p>}
    </section>
  );
}

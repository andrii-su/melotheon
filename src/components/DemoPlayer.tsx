import { useEffect, useState } from "react";
import { buildMusicPlan, ComposerSettingsSchema } from "../domain/composer";
import { useComposerStore } from "../state/composer-store";
import { player } from "../services/audio/player";
import { preloadStrudel } from "../services/audio/strudel-audio-engine";
import { usePlayerStore } from "../state/player-store";

export function DemoPlayer() {
  const { status, error, plan: activePlan } = usePlayerStore();
  const settings = useComposerStore((state) => state.settings);
  const valid = ComposerSettingsSchema.safeParse(settings);
  const draft = valid.success ? buildMusicPlan(valid.data) : null;
  const changed = draft !== null && JSON.stringify(draft) !== JSON.stringify(activePlan);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = () => {
    setLoadError(null);
    void preloadStrudel().then(() => setReady(true)).catch(() => {
      setLoadError("Unable to load the audio engine. Please retry.");
    });
  };

  useEffect(() => {
    let mounted = true;
    void preloadStrudel().then(() => {
      if (mounted) setReady(true);
    }).catch(() => {
      if (mounted) setLoadError("Unable to load the audio engine. Please retry.");
    });
    const stop = () => { void player.stop(); };
    window.addEventListener("pagehide", stop);
    return () => {
      mounted = false;
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, []);

  return (
    <section className="demo-player" aria-labelledby="demo-title">
      <div>
        <p className="eyebrow">02 / Listen to your mix</p>
        <h2 id="demo-title">{draft?.title ?? "Choose your genres"}</h2>
        <p>{settings.bpm} BPM · {draft?.tracks.length ?? 0} synth voices · One repeating 4-beat bar</p>
      </div>
      <div className="transport">
        <button onClick={() => { if (draft) void player.play(draft); }} disabled={!ready || !draft || status === "loading" || (status === "playing" && !changed)}>
          {!ready ? "Loading engine…" : status === "loading" ? "Starting…" : status === "playing" ? (changed ? "Apply & replay" : "Playing") : "Play"}
        </button>
        <button className="secondary" onClick={() => void player.stop()} disabled={status !== "loading" && status !== "playing" && status !== "error"}>
          Stop
        </button>
        {loadError && <button className="secondary" onClick={load}>Retry loading</button>}
      </div>
      {status === "playing" && <p className="now-playing">Now playing: {activePlan?.title} · {activePlan?.bpm} BPM</p>}
      {status === "playing" && changed && <p className="pending-changes">Your new settings are ready to apply.</p>}
      <p className="control-hint">Local synth preview. Genre choices blend simple motifs; AI generation comes later.</p>
      <p className="player-status" role="status" aria-live="polite">Player: {status}</p>
      {(error || loadError) && <p className="player-error" role="alert">{error || loadError}</p>}
    </section>
  );
}

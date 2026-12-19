import { ArrangementControls } from "./components/ArrangementControls";
import { EffectsControls } from "./components/EffectsControls";
import { EmotionSpectrum } from "./components/EmotionSpectrum";
import { GenreMap } from "./components/GenreMap";
import { PromptPanel } from "./components/PromptPanel";
import { RenderCompare } from "./components/RenderCompare";
import { RenderEngineStatus } from "./components/RenderEngineStatus";
import { StudioPlayer } from "./components/StudioPlayer";
import { Timeline } from "./components/Timeline";
import { player } from "./services/audio/player";
import { localRenderProvider } from "./services/models/local-render";
import { usePlayerStore } from "./state/player-store";
import { useComposedPlan } from "./state/use-composed-plan";
import { useEndlessEvolution } from "./state/use-endless-evolution";
import { useAutoMix, useLiveMix } from "./state/use-live-mix";
import { usePlayhead } from "./state/use-playhead";
import { useRenderEngine } from "./state/use-render-engine";
import { useCompanionControl } from "./state/use-companion-control";
import { useStudioStore } from "./state/studio-store";

export function App() {
  const settings = useStudioStore((state) => state.settings);
  const reset = useStudioStore((state) => state.reset);
  const { plan, error } = useComposedPlan(settings);
  const renderEngine = useRenderEngine(localRenderProvider);
  const companion = useCompanionControl(renderEngine.status?.ready !== true, renderEngine.recheck);
  const { plan: activePlan, status, startedAt } = usePlayerStore();
  const currentBar = usePlayhead(activePlan, status, startedAt);
  useEndlessEvolution(plan, activePlan, status, startedAt);
  // The mixer acts on what plays; before playback it shows the composed plan.
  const mixedPlan = activePlan?.version === 2 && status === "playing" ? activePlan : plan;
  const autoMix = useAutoMix(mixedPlan);
  useLiveMix(settings.mixer, settings.master);
  const mixFollows = mixedPlan === activePlan && status === "playing" && currentBar !== null;
  // The playhead belongs to the playing plan; show it only when that is the one on screen.
  const timelineBar = activePlan === plan ? currentBar : null;
  const position = plan?.version === 2 && timelineBar !== null ? (plan.bars <= 1 ? 0 : timelineBar / (plan.bars - 1)) : null;
  return (
    <main className="workspace">
      <header>
        <span className="wordmark">MELOTHEON</span>
        <span className="badge">Generative music studio</span>
      </header>
      <section className="intro" aria-labelledby="welcome-title">
        <p className="eyebrow">Describe a feeling. Hear it unfold.</p>
        <h1 id="welcome-title">Music that grows,<br />not just loops.</h1>
        <p className="description">
          Describe a mood or pick styles, set an emotional journey, and the engine composes an arrangement
          that builds, drops and evolves. Every seed gives a new variation.
        </p>
        <button className="text-button" onClick={reset}>Reset everything</button>
      </section>
      <div className="studio-grid">
        <div className="studio-main">
          <PromptPanel />
          <GenreMap position={position} />
          <EmotionSpectrum />
          <ArrangementControls />
          <EffectsControls plan={mixedPlan?.version === 2 ? mixedPlan : null} auto={autoMix}
            bar={mixFollows ? currentBar : 0} following={mixFollows} />
          {plan && <Timeline plan={plan} currentBar={timelineBar}
            onSeek={activePlan === plan && status === "playing" ? (bar) => void player.seek(bar) : undefined} />}
          <RenderCompare plan={plan?.version === 2 ? plan : null} renderEngine={{ provider: localRenderProvider, status: renderEngine.status }} />
        </div>
        <aside className="studio-side">
          <StudioPlayer plan={plan} error={error} currentBar={currentBar} />
          <RenderEngineStatus engine={renderEngine} companion={companion} />
        </aside>
      </div>
      <footer>
        <span>Web Audio · Strudel · seeded generative engine</span>
        <span>Local keyword prompts; LLM and model providers plug in later.</span>
      </footer>
    </main>
  );
}

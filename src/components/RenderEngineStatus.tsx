import { LocalRenderProvider } from "../services/models/local-render";
import { useRenderEngine } from "../state/use-render-engine";

const provider = new LocalRenderProvider();

/**
 * The AI-render entry point: whether the local render engine (the companion
 * on this machine) is available, and how to install it when it is not.
 * The render action itself lands in the Compare panel.
 */
export function RenderEngineStatus() {
  const { checking, status, recheck } = useRenderEngine(provider);
  const ready = status?.ready === true;
  return (
    <section className="render-engine" aria-labelledby="render-engine-title">
      <div className="render-engine-row">
        <h3 id="render-engine-title">Local AI render</h3>
        {/* Disabled until the render action lands with the Compare panel's progress and A/B. */}
        <button type="button" disabled title={ready ? "Rendering from the app arrives in the next update" : "Install and start the local render engine first"}>
          AI render
        </button>
      </div>
      <p className="render-engine-hint" role="status">
        {status === undefined ? "Looking for the local render engine…"
          : ready ? `Local engine ready: ${status.model ?? "ACE-Step"}.`
          : status.hint}
      </p>
      {!ready && status && (
        <button type="button" className="text-button" disabled={checking} onClick={recheck}>
          {checking ? "Checking…" : "Check again"}
        </button>
      )}
    </section>
  );
}

import { CopyCommand } from "./CopyCommand";
import { RenderModelSettings } from "./RenderModelSettings";
import type { RenderEngineState } from "../state/use-render-engine";

interface RenderEngineStatusProps {
  readonly engine: RenderEngineState & { recheck: () => void };
}

/** Runs every render check in a terminal and prints PASS/FAIL with fixes. */
const DOCTOR_COMMAND = "npm run render-doctor";

/**
 * Whether the local render engine (the companion on this machine) is
 * available; when not, the failed check, the command that fixes it, and the
 * doctor command that checks everything. "AI render" leads to the render
 * controls in the Compare panel.
 */
export function RenderEngineStatus({ engine: { checking, status, recheck } }: RenderEngineStatusProps) {
  const ready = status?.ready === true;
  return (
    <section className="render-engine" aria-labelledby="render-engine-title">
      <div className="render-engine-row">
        <h3 id="render-engine-title">Local AI render</h3>
        <button type="button" disabled={!ready} title={ready ? undefined : "Install and start the local render engine first"}
          onClick={() => document.getElementById("ai-render-title")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
          AI render
        </button>
      </div>
      <p className="render-engine-hint" role="status" data-check={status?.check}>
        {status === undefined ? "Looking for the local render engine…"
          : ready ? `Local engine ready: ${status.model ?? "ACE-Step"}.`
          : status.hint}
      </p>
      {!ready && status && (
        <>
          {status.fix && <CopyCommand label="Fix:" command={status.fix} />}
          {status.fix !== DOCTOR_COMMAND && <CopyCommand label="Check everything:" command={DOCTOR_COMMAND} />}
          <button type="button" className="text-button" disabled={checking} onClick={recheck}>
            {checking ? "Checking…" : "Check again"}
          </button>
        </>
      )}
      <RenderModelSettings refreshKey={status} />
    </section>
  );
}

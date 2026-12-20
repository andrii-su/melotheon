import { useState } from "react";
import type { CompanionControl } from "../state/use-companion-control";
import type { RenderEngineState } from "../state/use-render-engine";

interface RenderEngineStatusProps {
  readonly engine: RenderEngineState & { recheck: () => void };
  /** Starts the engine through the dev server; its `status` is null where that is not possible (desktop, production build). */
  readonly companion: CompanionControl;
}

/** Log lines shown under "Engine log". */
const SHOWN_LOG_LINES = 40;

/** What the dev server says about the companion it started, in one line; null when there is nothing to add. */
function controlMessage(companion: CompanionControl): string | null {
  switch (companion.status?.state) {
    case "starting": return "Starting the engine…";
    case "elsewhere": return "An engine started elsewhere (a terminal) already runs; the app uses that one.";
    case "exited":
    case "unavailable": return companion.status.error ?? "The engine stopped.";
    default: return null;
  }
}

/** Runs every render check in a terminal and prints PASS/FAIL with fixes. */
const DOCTOR_COMMAND = "npm run render-doctor";

/** A shell command with a button that copies it. */
function CopyCommand({ command, label }: { readonly command: string; readonly label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard access (an insecure origin or a denied permission): the command stays selectable.
    }
  }
  return (
    <div className="render-engine-command">
      <span>{label}</span>
      <code>{command}</code>
      <button type="button" className="text-button" aria-label={`Copy: ${command}`} onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

/**
 * Whether the local render engine (the companion on this machine) is
 * available. When it is not running and the app runs on the dev server,
 * "Start engine" starts it and its log appears here; otherwise the failed
 * check, the command that fixes it, and the doctor command that checks
 * everything. "AI render" leads to the render controls in the Compare
 * panel.
 */
export function RenderEngineStatus({ engine: { checking, status, recheck }, companion }: RenderEngineStatusProps) {
  const ready = status?.ready === true;
  const control = companion.status;
  const ownEngine = control?.state === "running" || control?.state === "starting";
  const canStart = control !== null && !ownEngine && control.state !== "unavailable";
  const message = controlMessage(companion);
  const log = control?.log.slice(-SHOWN_LOG_LINES) ?? [];
  return (
    <section className="render-engine" aria-labelledby="render-engine-title">
      <div className="render-engine-row">
        <h3 id="render-engine-title">Local AI render</h3>
        <button type="button" disabled={!ready} title={ready ? undefined : "Start the local render engine first"}
          onClick={() => document.getElementById("ai-render-title")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
          AI render
        </button>
      </div>
      <p className="render-engine-hint" role="status" data-check={status?.check}>
        {status === undefined ? "Looking for the local render engine…"
          : ready ? `Local engine ready: ${status.model ?? "ACE-Step"}.`
          : status.hint}
      </p>
      {message && <p className={control?.state === "exited" || control?.state === "unavailable" ? "selection-error" : "render-engine-hint"} role="alert">{message}</p>}
      {!ready && status && status.fix && <CopyCommand label="Fix:" command={status.fix} />}
      {!ready && status && status.fix !== DOCTOR_COMMAND && <CopyCommand label="Check everything:" command={DOCTOR_COMMAND} />}
      <div className="render-engine-actions">
        {canStart && !ready && (
          <button type="button" disabled={companion.busy} onClick={companion.start}>{control.state === "exited" ? "Start engine again" : "Start engine"}</button>
        )}
        {ownEngine && (
          <button type="button" className="text-button" disabled={companion.busy} onClick={companion.stop}>Stop engine</button>
        )}
        {!ready && status && (
          <button type="button" className="text-button" disabled={checking} onClick={recheck}>
            {checking ? "Checking…" : "Check again"}
          </button>
        )}
      </div>
      {log.length > 0 && (
        <details className="render-engine-log">
          <summary>Engine log ({control?.log.length} lines)</summary>
          <pre>{log.join("\n")}</pre>
        </details>
      )}
    </section>
  );
}

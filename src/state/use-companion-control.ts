import { useCallback, useEffect, useState } from "react";
import { companionControl, type CompanionStatus } from "../services/models/companion-control";

/** How often to refresh the companion's status and log while the engine is not ready. */
export const CONTROL_POLL_MS = 2000;

/** The "Start engine" control: null `status` means the app does not run on the dev server, so it cannot start the engine. */
export interface CompanionControl {
  readonly status: CompanionStatus | null;
  /** True while a start or stop request is on its way. */
  readonly busy: boolean;
  start(): void;
  stop(): void;
}

/**
 * Follow the dev server's companion: once at startup, and every
 * {@link CONTROL_POLL_MS} while `active` (the engine is not ready, so the
 * user may be starting it and wants its log). `onChange` runs after a start
 * or stop, so the engine status can be checked again.
 */
export function useCompanionControl(active: boolean, onChange: () => void): CompanionControl {
  const [status, setStatus] = useState<CompanionStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    const refresh = () => companionControl(undefined, abort.signal).then(setStatus, () => undefined);
    void refresh();
    if (!active) return () => abort.abort();
    const timer = setInterval(() => void refresh(), CONTROL_POLL_MS);
    return () => { clearInterval(timer); abort.abort(); };
  }, [active]);

  // A companion that just came up (or went away) changes what the engine check finds.
  const state = status?.state;
  useEffect(() => { if (state === "running" || state === "elsewhere" || state === "exited") onChange(); }, [state, onChange]);

  const act = useCallback((action: "start" | "stop") => {
    setBusy(true);
    companionControl(action).then((next) => { if (next) setStatus(next); }, () => undefined).finally(() => {
      setBusy(false);
      onChange();
    });
  }, [onChange]);

  return { status, busy, start: useCallback(() => act("start"), [act]), stop: useCallback(() => act("stop"), [act]) };
}

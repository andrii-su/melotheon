import { useCallback, useEffect, useRef, useState } from "react";
import type { RestyleProvider, RestyleStatus } from "../services/models/model-provider";

/** What the app knows about the local render engine. */
export type RenderEngineState = { readonly checking: true; readonly status?: RestyleStatus } | { readonly checking: false; readonly status: RestyleStatus };

/** How often to look again while the engine is not ready (it may be starting, or set up in a terminal). */
export const RECHECK_MS = 5000;

/**
 * Ask `provider` whether it can render: at startup, when the window regains
 * focus, every few seconds while it is not ready and the page is visible, and
 * when `recheck` is called.
 */
export function useRenderEngine(provider: Pick<RestyleProvider, "status">): RenderEngineState & { recheck: () => void } {
  const [state, setState] = useState<RenderEngineState>({ checking: true });
  const current = useRef<AbortController | null>(null);

  const recheck = useCallback(() => {
    current.current?.abort();
    const abort = new AbortController();
    current.current = abort;
    setState((previous) => ({ checking: true, ...(previous.status ? { status: previous.status } : {}) }));
    provider.status(abort.signal).then(
      (status) => { if (!abort.signal.aborted) setState({ checking: false, status }); },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        setState({ checking: false, status: { ready: false, hint: error instanceof Error ? error.message : "The render engine could not be checked.", presets: {} } });
      },
    );
  }, [provider]);

  const ready = state.status?.ready === true;
  useEffect(() => {
    if (ready || state.checking) return;
    const timer = setTimeout(() => { if (document.visibilityState === "visible") recheck(); }, RECHECK_MS);
    return () => clearTimeout(timer);
  }, [ready, state, recheck]);

  useEffect(() => {
    recheck();
    window.addEventListener("focus", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      current.current?.abort();
    };
  }, [recheck]);

  return { ...state, recheck };
}

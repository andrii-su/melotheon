import { useCallback, useEffect, useRef, useState } from "react";
import type { RestyleProvider, RestyleStatus } from "../services/models/model-provider";

/** What the app knows about the local render engine. */
export type RenderEngineState = { readonly checking: true; readonly status?: RestyleStatus } | { readonly checking: false; readonly status: RestyleStatus };

/**
 * Ask `provider` whether it can render: at startup, when the window regains
 * focus (the user may have just started the companion in a terminal), and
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

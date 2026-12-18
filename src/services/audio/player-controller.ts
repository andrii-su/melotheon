import type { MusicPlan } from "../../domain/music-plan";
import { usePlayerStore } from "../../state/player-store";
import type { AudioEngine } from "./audio-engine";

export class PlayerController {
  private current = 0;
  constructor(private readonly engine: AudioEngine) {}

  /** Increases on every play or stop request; lets callers detect that a newer request superseded theirs. */
  get revision(): number {
    return this.current;
  }

  async play(plan: MusicPlan): Promise<void> {
    const revision = ++this.current;
    const store = usePlayerStore.getState();
    store.setPlan(plan);
    store.setStatus("loading");
    try {
      await this.engine.play(plan);
      if (revision === this.current) store.setStatus("playing");
    } catch (error) {
      if (revision === this.current) {
        store.setError(error instanceof Error ? error.message : "Unable to start audio");
      }
    }
  }

  async stop(): Promise<void> {
    const revision = ++this.current;
    const store = usePlayerStore.getState();
    try {
      await this.engine.stop();
      if (revision === this.current) store.setStatus(store.plan ? "ready" : "idle");
    } catch (error) {
      if (revision === this.current) {
        store.setError(error instanceof Error ? error.message : "Unable to stop audio");
      }
    }
  }
}

import type { MusicPlan } from "../../domain/music-plan";
import { planSeconds } from "../../domain/tempo";
import { usePlayerStore } from "../../state/player-store";
import type { AudioEngine } from "./audio-engine";

export class PlayerController {
  private current = 0;
  constructor(private readonly engine: AudioEngine) {}

  /** Increases on every play or stop request; lets callers detect that a newer request superseded theirs. */
  get revision(): number {
    return this.current;
  }

  /**
   * Play `plan` from bar `fromBar`. The recorded start time is shifted back by
   * the skipped bars, so the playhead and the endless hand-over timer read the
   * seeked position without knowing about seeks.
   */
  async play(plan: MusicPlan, fromBar = 0): Promise<void> {
    const revision = ++this.current;
    const store = usePlayerStore.getState();
    store.setPlan(plan);
    store.setStatus("loading");
    try {
      await this.engine.play(plan, fromBar);
      const skippedMs = plan.version === 2 ? planSeconds(plan, 0, fromBar) * 1000 : 0;
      if (revision === this.current) store.setStatus("playing", performance.now() - skippedMs);
    } catch (error) {
      if (revision === this.current) {
        store.setError(error instanceof Error ? error.message : "Unable to start audio");
      }
    }
  }

  /**
   * Queue `plan` to follow the playing plan seamlessly. The store switches to
   * it when it actually starts; a later play or stop cancels the switch.
   */
  async continueWith(plan: MusicPlan): Promise<void> {
    const revision = ++this.current;
    const store = usePlayerStore.getState();
    try {
      const seconds = await this.engine.continueWith(plan);
      if (revision !== this.current) return;
      // Timers fire late; the audio clock does not, so record the exact start.
      const startsAt = performance.now() + seconds * 1000;
      setTimeout(() => {
        if (revision === this.current) usePlayerStore.getState().beginPlan(plan, startsAt);
      }, seconds * 1000);
    } catch (error) {
      if (revision !== this.current || (error instanceof DOMException && error.name === "AbortError")) return;
      store.setError(error instanceof Error ? error.message : "Unable to continue playback");
    }
  }

  /** Start the audio session without playing, so its output can be tapped first (call from a user gesture). */
  async prepare(): Promise<void> {
    await this.engine.initialize();
  }

  /** Restart the plan in the player from bar `bar`; does nothing when nothing is playing. */
  async seek(bar: number): Promise<void> {
    const { plan, status } = usePlayerStore.getState();
    if (!plan || status !== "playing") return;
    await this.play(plan, bar);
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

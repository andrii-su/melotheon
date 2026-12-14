import { PlayerController } from "./player-controller";
import { StrudelAudioEngine } from "./strudel-audio-engine";

const engine = new StrudelAudioEngine();
export const player = new PlayerController(engine);

if (import.meta.hot) {
  import.meta.hot.dispose(() => { void engine.dispose(); });
}

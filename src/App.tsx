import { MusicControls } from "./components/MusicControls";
import { DemoPlayer } from "./components/DemoPlayer";

export function App() {
  return (
    <main className="workspace">
      <header>
        <span className="wordmark">MELOTHEON</span>
        <span className="badge">Music playground</span>
      </header>
      <section className="intro" aria-labelledby="welcome-title">
        <p className="eyebrow">Your next idea starts here</p>
        <h1 id="welcome-title">A mood. A rhythm.<br />Something of your own.</h1>
        <p className="description">
          Blend a few genres, find the feeling, and shape a loop.
          A little space to experiment with what comes next.
        </p>
      </section>
      <MusicControls />
      <DemoPlayer />
      <footer>
        <span>Web Audio · Strudel</span>
        <span>Prompt generation and your local library are coming next.</span>
      </footer>
    </main>
  );
}

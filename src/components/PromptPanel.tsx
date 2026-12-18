import { useState } from "react";
import { LocalPromptInterpreter } from "../services/llm/prompt-interpreter";
import { useStudioStore } from "../state/studio-store";

const interpreter = new LocalPromptInterpreter();

const examples = [
  "calm dreamy ambient that slowly builds, then energetic house",
  "сумний лоуфай з трохи джазу, без барабанів",
  "dark techno at 132 bpm → epic cinematic, 2 minutes",
];

/** Free-text prompt that fills the controls below via the prompt interpreter. */
export function PromptPanel() {
  const { settings, matches, interpretedBy, update, applyInterpretation } = useStudioStore();
  const [error, setError] = useState<string | null>(null);

  const interpret = async (prompt: string) => {
    setError(null);
    update({ prompt });
    try {
      const result = await interpreter.interpret({ prompt });
      applyInterpretation(result.intent, result.matches, result.provider);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not interpret the prompt");
    }
  };

  return (
    <section className="panel prompt-panel" aria-labelledby="prompt-title">
      <p className="eyebrow">01 / Describe it</p>
      <h2 id="prompt-title">What should it feel like?</h2>
      <form onSubmit={(event) => { event.preventDefault(); void interpret(settings.prompt); }}>
        <label className="visually-hidden" htmlFor="prompt">Music description</label>
        <textarea
          id="prompt" rows={3} value={settings.prompt} maxLength={500}
          placeholder="e.g. melancholic lo-fi with piano that turns hopeful, 90 bpm"
          onChange={(event) => update({ prompt: event.target.value })}
        />
        <div className="transport">
          <button type="submit">Interpret prompt</button>
        </div>
      </form>
      <div className="examples" aria-label="Example prompts">
        {examples.map((example) => (
          <button key={example} type="button" className="chip-button" onClick={() => void interpret(example)}>{example}</button>
        ))}
      </div>
      {matches.length > 0 && (
        <div className="matches" aria-live="polite">
          <span className="control-hint">Understood ({interpretedBy}):</span>
          {matches.map((match, index) => (
            <span key={`${match.term}-${index}`} className={`match match-${match.category}`} title={match.detail}>
              {match.term} <small>→ {match.detail}</small>
            </span>
          ))}
        </div>
      )}
      {interpretedBy && matches.length === 0 && <p className="control-hint">No keywords recognised; defaults applied.</p>}
      {error && <p className="player-error" role="alert">{error}</p>}
    </section>
  );
}

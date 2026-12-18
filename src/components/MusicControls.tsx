import { genreLabels, genreOptions, moodLabels, moodOptions } from "../domain/composer";
import { useComposerStore } from "../state/composer-store";

const moodDescriptions = {
  bright: "Open & uplifting", warm: "Soft & familiar", melancholic: "Reflective & wistful", dark: "Tense & mysterious",
};

export function MusicControls() {
  const { settings, update, toggleGenre, reset } = useComposerStore();
  return (
    <section className="music-controls" aria-labelledby="controls-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">01 / Shape your sound</p>
          <h2 id="controls-title">Find your mix</h2>
        </div>
        <button className="text-button" onClick={reset}>Reset controls</button>
      </div>
      <fieldset className="genre-field">
        <legend>Genres <span>Choose one or combine a few</span></legend>
        <div className="genre-options">
          {genreOptions.map((genre) => (
            <label className="genre-chip" key={genre}>
              <input type="checkbox" checked={settings.genres.includes(genre)} onChange={() => toggleGenre(genre)} aria-describedby="genre-help" />
              <span><span aria-hidden="true">{settings.genres.includes(genre) ? "✓" : "+"}</span> {genreLabels[genre]}</span>
            </label>
          ))}
        </div>
        <p id="genre-help" className={settings.genres.length ? "control-hint" : "selection-error"}>
          {settings.genres.length ? `${settings.genres.length} selected · Each genre adds a synth motif.` : "Select at least one genre to play."}
        </p>
      </fieldset>
      <fieldset className="mood-field">
        <legend>Mood <span>Set the emotional color</span></legend>
        <div className="mood-options">
          {moodOptions.map((mood) => (
            <label className="mood-option" key={mood}>
              <input type="radio" name="mood" value={mood} checked={settings.mood === mood} onChange={() => update({ mood })} />
              <span><strong>{moodLabels[mood]}</strong><small>{moodDescriptions[mood]}</small></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="slider-grid">
        <div className="slider-control">
          <label htmlFor="tempo">Tempo <output htmlFor="tempo">{settings.bpm} <small>BPM</small></output></label>
          <input id="tempo" type="range" min="30" max="300" step="1" value={settings.bpm} onChange={(event) => update({ bpm: Number(event.target.value) })} aria-valuetext={`${settings.bpm} beats per minute`} />
          <div className="range-labels"><span>Slow</span><span>Fast</span></div>
        </div>
        <div className="slider-control">
          <label htmlFor="energy">Energy <output htmlFor="energy">{settings.energy}<small>%</small></output></label>
          <input id="energy" type="range" min="0" max="100" step="1" value={settings.energy} onChange={(event) => update({ energy: Number(event.target.value) })} />
          <div className="range-labels"><span>Sparse</span><span>Busy</span></div>
        </div>
        <div className="slider-control">
          <label htmlFor="volume">Volume <output htmlFor="volume">{settings.volume}<small>%</small></output></label>
          <input id="volume" type="range" min="0" max="100" step="1" value={settings.volume} onChange={(event) => update({ volume: Number(event.target.value) })} />
          <div className="range-labels"><span>Muted</span><span>Full</span></div>
        </div>
      </div>
      <p className="control-hint">Changes apply when you press Play or Apply &amp; replay. Stop is always available during playback.</p>
    </section>
  );
}

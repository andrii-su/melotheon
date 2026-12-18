import { MAX_BARS } from "../engine/form";
import { roles, type Role } from "../engine/styles";
import { useStudioStore } from "../state/studio-store";

const roleLabels: Record<Role, string> = {
  kick: "Kick", snare: "Snare", hat: "Hats", bass: "Bass", pad: "Pad", chords: "Chords", arp: "Arp", lead: "Melody",
};
const emphasisCycle = [1, 1.6, 0] as const;
const emphasisLabel = (value: number) => value === 0 ? "off" : value > 1 ? "more" : "auto";

/** Length, tempo, seed, volume and per-instrument emphasis. */
export function ArrangementControls() {
  const { settings, update, reseed } = useStudioStore();
  const cycleRole = (role: Role) => {
    const current = settings.roles[role] ?? 1;
    const next = emphasisCycle[(emphasisCycle.findIndex((value) => value === current) + 1) % emphasisCycle.length];
    const changed = { ...settings.roles, [role]: next };
    if (next === 1) delete changed[role];
    update({ roles: changed });
  };
  const allMuted = roles.every((role) => settings.roles[role] === 0);
  return (
    <section className="panel" aria-labelledby="arrangement-title">
      <p className="eyebrow">04 / Arrangement</p>
      <h2 id="arrangement-title">Length, tempo and instruments</h2>
      <div className="slider-grid">
        <div className="slider-control">
          <label htmlFor="bars">Length <output>{settings.bars} <small>bars</small></output></label>
          <input id="bars" type="range" min="8" max={MAX_BARS} step="4" value={settings.bars} onChange={(event) => update({ bars: Number(event.target.value) })} />
          <div className="range-labels"><span>Sketch</span><span>Long journey</span></div>
        </div>
        <div className="slider-control">
          <label htmlFor="tempo">
            Tempo <output>{settings.bpm ?? "auto"}{settings.bpm !== null && <small>BPM</small>}</output>
          </label>
          <input id="tempo" type="range" min="30" max="300" step="1" value={settings.bpm ?? 100} disabled={settings.bpm === null}
            onChange={(event) => update({ bpm: Number(event.target.value) })} />
          <label className="toggle">
            <input type="checkbox" checked={settings.bpm === null} onChange={(event) => update({ bpm: event.target.checked ? null : 100 })} />
            From style and emotion
          </label>
        </div>
        <div className="slider-control">
          <label htmlFor="volume">Volume <output>{Math.round(settings.volume * 100)}<small>%</small></output></label>
          <input id="volume" type="range" min="0" max="100" value={Math.round(settings.volume * 100)} onChange={(event) => update({ volume: Number(event.target.value) / 100 })} />
          <div className="range-labels"><span>Muted</span><span>Full</span></div>
        </div>
      </div>
      <div className="seed-row">
        <label htmlFor="seed">Seed</label>
        <input id="seed" type="text" maxLength={40} value={settings.seed} onChange={(event) => update({ seed: event.target.value })} />
        <button type="button" className="secondary" onClick={reseed}>New variation</button>
      </div>
      <fieldset>
        <legend>Instruments <span>auto → more → off</span></legend>
        <div className="examples">
          {roles.map((role) => {
            const value = settings.roles[role] ?? 1;
            return (
              <button key={role} type="button" className={`chip-button emphasis-${emphasisLabel(value)}`} aria-pressed={value !== 1}
                onClick={() => cycleRole(role)}>
                {roleLabels[role]}: {emphasisLabel(value)}
              </button>
            );
          })}
        </div>
        {allMuted && <p className="selection-error">Every instrument is off. Turn one back on to play.</p>}
        <label className="toggle">
          <input type="checkbox" checked={settings.instruments === "sampled"}
            onChange={(event) => update({ instruments: event.target.checked ? "sampled" : "synth" })} />
          Real instrument samples (piano, guitars, sax, drum kits; loaded online, synth when offline)
        </label>
      </fieldset>
    </section>
  );
}

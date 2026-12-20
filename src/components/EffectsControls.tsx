import type { MusicPlanV2 } from "../domain/music-plan";
import { hasOverrides, mixBar, neutralAutoBar, type AutoBar, type MasterParams } from "../engine/auto-mix";
import { effectPresetIds, effectPresetLabels, type EffectPresetId } from "../engine/effects";
import { roles } from "../engine/styles";
import { useStudioStore } from "../state/studio-store";
import { roleLabels } from "./role-labels";

interface EffectsControlsProps {
  /** The plan being mixed (the playing one, else the composed one); its instruments are shown. */
  plan: MusicPlanV2 | null;
  /** The plan's automatic mix, one entry per bar. */
  auto: readonly AutoBar[] | null;
  /** The bar whose values are shown: the playhead's while playing, else the first. */
  bar: number;
  /** Whether `bar` follows playback. */
  following: boolean;
}

interface ControlStateProps {
  /** Element id; the control points at it with `aria-describedby`. */
  id: string;
  manual: boolean;
  /** What the control is, for the reset button's accessible name, e.g. "Lead volume". */
  name: string;
  onReset: () => void;
}

/**
 * "auto" while a control follows the music, "manual ↺" (returns it to auto)
 * once set by hand. It stays one button in both states, so keyboard focus is
 * not lost when it is used.
 */
function ControlState({ id, manual, name, onReset }: ControlStateProps) {
  return (
    <button type="button" id={id} className={manual ? "control-state manual" : "control-state"} aria-disabled={!manual}
      aria-label={manual ? `${name}: manual, back to auto` : `${name}: auto`} title={manual ? "Back to auto" : "Follows the music"}
      onClick={() => { if (manual) onReset(); }}>
      {manual ? "manual ↺" : "auto"}
    </button>
  );
}

interface SliderProps {
  /** Element id of the slider; its state button gets `${id}-state`. */
  id: string;
  label: string;
  /** Accessible name of the control, e.g. "Lead volume". */
  name: string;
  min: number;
  max: number;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  manual: boolean;
  onReset: () => void;
}

function Slider({ id, label, name, min, max, value, disabled, onChange, manual, onReset }: SliderProps) {
  return (
    <div className="effects-control">
      <label className="effects-slider">
        <span>{label}</span>
        <input type="range" id={id} aria-label={name} aria-describedby={`${id}-state`} min={min} max={max} value={Math.round(value)} disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))} />
      </label>
      <ControlState id={`${id}-state`} manual={manual} name={name} onReset={onReset} />
    </div>
  );
}

/** The master controls: shown percentages and the range of each. */
const masterControls: readonly { field: keyof MasterParams; label: string; min: number; max: number }[] = [
  { field: "space", label: "Space", min: 0, max: 100 },
  { field: "tone", label: "Tone", min: 50, max: 150 },
  { field: "level", label: "Level", min: 0, max: 200 },
  { field: "drive", label: "Drive", min: 0, max: 100 },
];

/**
 * Per-instrument effect, amount, volume, mute and solo, plus the master. The
 * values follow the genre map and the mood bar by bar; a control the user
 * changes becomes manual until it is returned to auto. Changes apply while it plays.
 */
export function EffectsControls({ plan, auto, bar, following }: EffectsControlsProps) {
  const { settings, setStrip, resetStrip, setMaster, resetMaster, resetMix } = useStudioStore();
  const autoBar = auto?.[Math.min(bar, auto.length - 1)] ?? neutralAutoBar;
  const { strips, master } = mixBar(autoBar, settings.mixer, settings.master);
  const overridden = hasOverrides(settings.mixer, settings.master);
  const present = roles.filter((role) => !plan || plan.tracks.some((track) => track.role === role));
  return (
    <section className="panel" aria-labelledby="effects-title">
      <p className="eyebrow">05 / Sound</p>
      <div className="effects-heading">
        <h2 id="effects-title">Effects and mix</h2>
        <button type="button" className="chip-button" aria-disabled={!overridden}
          onClick={() => { if (overridden) resetMix(); }}>All back to auto</button>
      </div>
      <p className="control-hint">
        Effects and levels follow the genre map and the mood. Change a control to set it by hand; ↺ returns it to auto.
      </p>
      <p className="effects-bar" aria-live="off">{following ? `Following bar ${bar + 1}` : "Showing bar 1"}</p>
      <div className="effects-list">
        {present.map((role) => {
          const strip = strips[role];
          const override = settings.mixer[role] ?? {};
          const name = roleLabels[role];
          const id = `fx-${role}`;
          return (
            <div key={role} className="effects-row" role="group" aria-labelledby={`${id}-name`}>
              <span id={`${id}-name`} className="effects-name">{name}</span>
              <div className="effects-control">
                <select aria-label={`${name} effect`} aria-describedby={`${id}-effect-state`} value={strip.preset}
                  onChange={(event) => setStrip(role, { preset: event.target.value as EffectPresetId })}>
                  {effectPresetIds.map((preset) => <option key={preset} value={preset}>{effectPresetLabels[preset]}</option>)}
                </select>
                <ControlState id={`${id}-effect-state`} manual={override.preset !== undefined} name={`${name} effect`}
                  onReset={() => resetStrip(role, "preset")} />
              </div>
              <Slider id={`${id}-amount`} label="Amount" name={`${name} amount`} min={0} max={100} value={strip.amount * 100}
                disabled={strip.preset === "dry"} onChange={(value) => setStrip(role, { amount: value / 100 })}
                manual={override.amount !== undefined} onReset={() => resetStrip(role, "amount")} />
              <Slider id={`${id}-volume`} label="Volume" name={`${name} volume`} min={0} max={200} value={strip.volume * 100}
                onChange={(value) => setStrip(role, { volume: value / 100 })}
                manual={override.volume !== undefined} onReset={() => resetStrip(role, "volume")} />
              {/* Switching off removes the override rather than storing false, so it does not count as manual. */}
              <button type="button" className="chip-button" aria-pressed={strip.muted}
                onClick={() => strip.muted ? resetStrip(role, "muted") : setStrip(role, { muted: true })}>Mute</button>
              <button type="button" className="chip-button" aria-pressed={strip.solo}
                onClick={() => strip.solo ? resetStrip(role, "solo") : setStrip(role, { solo: true })}>Solo</button>
            </div>
          );
        })}
        <div className="effects-row effects-master" role="group" aria-labelledby="fx-master-name">
          <span id="fx-master-name" className="effects-name">Master</span>
          {masterControls.map(({ field, label, min, max }) => (
            <Slider key={field} id={`fx-master-${field}`} label={label} name={`Master ${label.toLowerCase()}`} min={min} max={max}
              value={master[field] * 100} onChange={(value) => setMaster({ [field]: value / 100 })}
              manual={settings.master[field] !== undefined} onReset={() => resetMaster(field)} />
          ))}
        </div>
      </div>
    </section>
  );
}

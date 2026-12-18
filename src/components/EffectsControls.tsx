import type { ReactNode } from "react";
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
  manual: boolean;
  /** What the control is, for the reset button's accessible name, e.g. "Lead volume". */
  name: string;
  onReset: () => void;
}

/** "auto" for a control that follows the music; a "manual ↺" button that returns it to auto otherwise. */
function ControlState({ manual, name, onReset }: ControlStateProps) {
  if (!manual) return <span className="control-state">auto</span>;
  return (
    <button type="button" className="control-state manual" onClick={onReset} aria-label={`${name}: manual, back to auto`} title="Back to auto">
      manual ↺
    </button>
  );
}

interface SliderProps {
  label: string;
  /** Accessible name of the control, e.g. "Lead volume". */
  name: string;
  min: number;
  max: number;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  state: ReactNode;
}

function Slider({ label, name, min, max, value, disabled, onChange, state }: SliderProps) {
  return (
    <div className="effects-control">
      <label className="effects-slider">
        <span>{label}</span>
        <input type="range" aria-label={name} min={min} max={max} value={Math.round(value)} disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))} />
      </label>
      {state}
    </div>
  );
}

/** The master controls: shown percentages and the range of each. */
const masterControls: readonly { field: keyof MasterParams; label: string; min: number; max: number }[] = [
  { field: "space", label: "Space", min: 0, max: 100 },
  { field: "tone", label: "Tone", min: 50, max: 150 },
  { field: "level", label: "Level", min: 0, max: 200 },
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
  const present = roles.filter((role) => !plan || plan.tracks.some((track) => track.role === role));
  return (
    <section className="panel" aria-labelledby="effects-title">
      <p className="eyebrow">05 / Sound</p>
      <div className="effects-heading">
        <h2 id="effects-title">Effects and mix</h2>
        {hasOverrides(settings.mixer, settings.master) && (
          <button type="button" className="chip-button" onClick={resetMix}>All back to auto</button>
        )}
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
                <select aria-label={`${name} effect`} value={strip.preset}
                  onChange={(event) => setStrip(role, { preset: event.target.value as EffectPresetId })}>
                  {effectPresetIds.map((preset) => <option key={preset} value={preset}>{effectPresetLabels[preset]}</option>)}
                </select>
                <ControlState manual={override.preset !== undefined} name={`${name} effect`} onReset={() => resetStrip(role, "preset")} />
              </div>
              <Slider label="Amount" name={`${name} amount`} min={0} max={100} value={strip.amount * 100} disabled={strip.preset === "dry"}
                onChange={(value) => setStrip(role, { amount: value / 100 })}
                state={<ControlState manual={override.amount !== undefined} name={`${name} amount`} onReset={() => resetStrip(role, "amount")} />} />
              <Slider label="Volume" name={`${name} volume`} min={0} max={200} value={strip.volume * 100}
                onChange={(value) => setStrip(role, { volume: value / 100 })}
                state={<ControlState manual={override.volume !== undefined} name={`${name} volume`} onReset={() => resetStrip(role, "volume")} />} />
              <button type="button" className="chip-button" aria-pressed={strip.muted} onClick={() => setStrip(role, { muted: !strip.muted })}>Mute</button>
              <button type="button" className="chip-button" aria-pressed={strip.solo} onClick={() => setStrip(role, { solo: !strip.solo })}>Solo</button>
            </div>
          );
        })}
        <div className="effects-row effects-master" role="group" aria-labelledby="fx-master-name">
          <span id="fx-master-name" className="effects-name">Master</span>
          {masterControls.map(({ field, label, min, max }) => (
            <Slider key={field} label={label} name={`Master ${label.toLowerCase()}`} min={min} max={max} value={master[field] * 100}
              onChange={(value) => setMaster({ [field]: value / 100 })}
              state={<ControlState manual={settings.master[field] !== undefined} name={`Master ${label.toLowerCase()}`}
                onReset={() => resetMaster(field)} />} />
          ))}
        </div>
      </div>
    </section>
  );
}

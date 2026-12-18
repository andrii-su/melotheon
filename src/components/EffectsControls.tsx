import type { MusicPlanV2 } from "../domain/music-plan";
import { effectiveStrips, effectPresetIds, effectPresetLabels, planEffectDefaults, type EffectPresetId } from "../engine/effects";
import { roles } from "../engine/styles";
import { useStudioStore } from "../state/studio-store";
import { roleLabels } from "./role-labels";

interface EffectsControlsProps {
  /** The plan being mixed (the playing one, else the composed one); its instruments and defaults are shown. */
  plan: MusicPlanV2 | null;
}

/** Per-instrument effect preset, amount, volume, mute and solo; changes apply live while playing. */
export function EffectsControls({ plan }: EffectsControlsProps) {
  const { settings, setStrip, resetStrip } = useStudioStore();
  const strips = effectiveStrips(plan ? planEffectDefaults(plan) : {}, settings.mixer);
  const present = roles.filter((role) => !plan || plan.tracks.some((track) => track.role === role));
  return (
    <section className="panel" aria-labelledby="effects-title">
      <p className="eyebrow">05 / Sound</p>
      <h2 id="effects-title">Effects and mix</h2>
      <p className="control-hint">Each instrument gets an effect preset and how much of it. Changes apply while it plays.</p>
      <div className="effects-list">
        {present.map((role) => {
          const strip = strips[role];
          const id = `fx-${role}`;
          return (
            <div key={role} className="effects-row" role="group" aria-labelledby={`${id}-name`}>
              <span id={`${id}-name`} className="effects-name">{roleLabels[role]}</span>
              <select aria-label={`${roleLabels[role]} effect`} value={strip.preset}
                onChange={(event) => setStrip(role, { preset: event.target.value as EffectPresetId })}>
                {effectPresetIds.map((preset) => <option key={preset} value={preset}>{effectPresetLabels[preset]}</option>)}
              </select>
              <label className="effects-slider">
                Amount
                <input type="range" min="0" max="100" value={Math.round(strip.amount * 100)} disabled={strip.preset === "dry"}
                  onChange={(event) => setStrip(role, { amount: Number(event.target.value) / 100 })} />
              </label>
              <label className="effects-slider">
                Volume
                <input type="range" min="0" max="200" value={Math.round(strip.volume * 100)}
                  onChange={(event) => setStrip(role, { volume: Number(event.target.value) / 100 })} />
              </label>
              <button type="button" className="chip-button" aria-pressed={strip.muted} onClick={() => setStrip(role, { muted: !strip.muted })}>Mute</button>
              <button type="button" className="chip-button" aria-pressed={strip.solo} onClick={() => setStrip(role, { solo: !strip.solo })}>Solo</button>
              {settings.mixer[role] && (
                <button type="button" className="text-button" onClick={() => resetStrip(role)}>Reset to style</button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

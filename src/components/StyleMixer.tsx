import { hasStyles } from "../domain/studio";
import { styleIds, styleProfiles, type StyleId, type StyleMix } from "../engine/styles";
import { useStudioStore } from "../state/studio-store";

function setWeight(mix: StyleMix, id: StyleId, percent: number): StyleMix {
  const next: StyleMix = { ...mix };
  if (percent > 0) next[id] = percent / 100;
  else delete next[id];
  return next;
}

/** Weighted style mix at the start, and optionally a different mix to crossfade into. */
export function StyleMixer() {
  const { settings, update } = useStudioStore();
  const transition = settings.endMix !== null;
  return (
    <section className="panel" aria-labelledby="styles-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">02 / Blend styles</p>
          <h2 id="styles-title">Style mix</h2>
        </div>
        <label className="toggle">
          <input
            type="checkbox" checked={transition}
            onChange={(event) => update({ endMix: event.target.checked ? { ...settings.startMix } : null })}
          />
          Crossfade to another mix
        </label>
      </div>
      <div className={`style-table${transition ? " with-end" : ""}`} role="group" aria-label="Style weights">
        <span className="column-label">Style</span>
        <span className="column-label">{transition ? "Start" : "Weight"}</span>
        {transition && <span className="column-label">End</span>}
        {styleIds.map((id) => (
          <StyleRow key={id} id={id} start={settings.startMix[id] ?? 0} end={transition ? settings.endMix?.[id] ?? 0 : null}
            onStart={(value) => update({ startMix: setWeight(settings.startMix, id, value) })}
            onEnd={(value) => update({ endMix: setWeight(settings.endMix ?? {}, id, value) })} />
        ))}
      </div>
      {!hasStyles(settings.startMix) && <p className="selection-error">Give at least one style a weight to play.</p>}
      {transition && !hasStyles(settings.endMix) && <p className="control-hint">The end mix is empty, so the start mix holds throughout.</p>}
    </section>
  );
}

interface StyleRowProps {
  id: StyleId;
  start: number;
  end: number | null;
  onStart: (percent: number) => void;
  onEnd: (percent: number) => void;
}

function StyleRow({ id, start, end, onStart, onEnd }: StyleRowProps) {
  const label = styleProfiles[id].label;
  return (
    <>
      <span className="style-name">{label} <small>{styleProfiles[id].bpm.typical} BPM</small></span>
      <input type="range" min="0" max="100" value={Math.round(start * 100)} aria-label={`${label} start weight`}
        onChange={(event) => onStart(Number(event.target.value))} />
      {end !== null && (
        <input type="range" min="0" max="100" value={Math.round(end * 100)} aria-label={`${label} end weight`}
          onChange={(event) => onEnd(Number(event.target.value))} />
      )}
    </>
  );
}

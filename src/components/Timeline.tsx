import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { tempoLabel } from "../domain/tempo";
import type { MusicPlanV2 } from "../domain/music-plan";
import { roles } from "../engine/styles";

const LANE = 6;
const CURVE = 60;

interface TimelineProps {
  plan: MusicPlanV2;
  /** Bar under the (approximate) playhead, or null when stopped. */
  currentBar: number | null;
  /** Seek playback to a bar; given only while this plan is the one playing. */
  onSeek?: (bar: number) => void;
}

function line(values: readonly number[]): string {
  return values.map((value, bar) => `${bar + 0.5},${(1 - value) * CURVE}`).join(" ");
}

/** Sections, energy and tension arcs, instrument activity and per-bar details of a plan. */
export function Timeline({ plan, currentBar, onSeek }: TimelineProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const focus = hovered ?? currentBar ?? 0;
  const bar = plan.timeline[focus];
  const lanes = roles.filter((role) => plan.tracks.some((track) => track.role === role));
  const height = CURVE + 8 + lanes.length * LANE;

  const barAt = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(plan.bars - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * plan.bars)));
  };
  // Keyboard seeking: arrows move the highlighted bar, Enter jumps there.
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      setHovered(Math.min(plan.bars - 1, Math.max(0, focus + step)));
    } else if (event.key === "Enter") {
      onSeek(focus);
    }
  };

  return (
    <section className="panel timeline" aria-labelledby="timeline-title">
      <p className="eyebrow">06 / How it develops</p>
      <h2 id="timeline-title">Timeline</h2>
      <p className="control-hint">
        {plan.bars} bars · {tempoLabel(plan)} · {plan.key} · {plan.sections.length} sections. Hover a bar for details{onSeek ? "; click to jump there" : ""}.
      </p>
      <div className={`timeline-canvas${onSeek ? " seekable" : ""}`} onMouseMove={(event) => setHovered(barAt(event))}
        onMouseLeave={() => setHovered(null)} onClick={onSeek ? (event) => onSeek(barAt(event)) : undefined}
        onKeyDown={onKey} tabIndex={onSeek ? 0 : undefined} aria-label={onSeek ? "Timeline: click or press Enter to jump to a bar" : undefined}>
        <div className="section-row">
          {plan.sections.map((section) => (
            <span key={section.startBar} className={`section-block section-${section.kind}`} style={{ flexGrow: section.bars }}>
              {section.bars >= 4 ? section.kind : ""}
            </span>
          ))}
        </div>
        <svg viewBox={`0 0 ${plan.bars} ${height}`} preserveAspectRatio="none" role="img"
          aria-label={`Energy and tension over ${plan.bars} bars, with instrument activity`}>
          <polyline points={line(plan.timeline.map((entry) => entry.energy))} className="energy-line" vectorEffect="non-scaling-stroke" />
          <polyline points={line(plan.timeline.map((entry) => entry.tension))} className="tension-line" vectorEffect="non-scaling-stroke" />
          {lanes.map((role, lane) => {
            const track = plan.tracks.find((candidate) => candidate.role === role)!;
            return track.bars.map((entry, index) => entry.events.length > 0 && (
              <rect key={`${role}-${index}`} x={index} y={CURVE + 8 + lane * LANE} width="1" height={LANE - 1}
                className={`lane lane-${role}`} opacity={0.35 + 0.65 * Math.min(1, entry.events.length / 8)} />
            ));
          })}
          {currentBar !== null && <rect x={currentBar} y="0" width="1" height={height} className="playhead" />}
          {hovered !== null && <rect x={hovered} y="0" width="1" height={height} className="hover-bar" />}
        </svg>
        <div className="lane-labels" aria-hidden="true">{lanes.join(" · ")}</div>
      </div>
      <div className="legend">
        <span className="legend-energy">Energy</span>
        <span className="legend-tension">Tension</span>
      </div>
      {bar && (
        <dl className="bar-details">
          <div><dt>Bar</dt><dd>{focus + 1}</dd></div>
          <div><dt>Chord</dt><dd>{bar.chord}</dd></div>
          <div><dt>Key</dt><dd>{bar.key ?? bar.mode}</dd></div>
          <div><dt>Style</dt><dd>{bar.style}</dd></div>
          <div><dt>Valence / arousal</dt><dd>{Math.round(bar.valence * 100)} / {Math.round(bar.arousal * 100)}</dd></div>
          <div><dt>Motif</dt><dd>{bar.motif.length > 0 ? bar.motif.join(", ") : "theme"}</dd></div>
        </dl>
      )}
    </section>
  );
}

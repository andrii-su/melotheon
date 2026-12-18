import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { styleTimeline, withStylePath, type StudioSettings } from "../domain/studio";
import {
  familyIds, familyLabels, genreLayout, mixAtPoint, mixLabel, pathKeyframes, pointAt, pointOfMix, styleFamilies,
  MAX_KEYFRAMES, type FamilyId, type MapKeyframe, type MapPoint,
} from "../engine/genre-map";
import { mixAt, styleIds, styleProfiles } from "../engine/styles";
import { useStudioStore } from "../state/studio-store";
import { appendKeyframe, finishGesture, type Gesture } from "./map-gestures";
import { placeLabels } from "./map-labels";

const familyColours: Record<FamilyId, string> = {
  chill: "#7dd3fc", electronic: "#b1a0ff", hiphop: "#fbbf24", heavy: "#f87171", groove: "#34d399",
};

const STEP = 0.02;
const BIG_STEP = 0.08;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** A gesture in progress, with the pointer that owns it and where it went down. */
type ActiveGesture = { readonly gesture: Gesture; readonly pointerId: number; readonly downX: number; readonly downY: number };

/** The settings fields one map edit changes, kept for undo. */
type PathState = Pick<StudioSettings, "stylePath" | "startMix" | "endMix">;

/** The map's drawing size in CSS pixels: as wide as its box, at least 320 tall. */
function useMapSize(): [RefObject<HTMLDivElement | null>, { width: number; height: number }] {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [box, { width, height: Math.round(Math.min(560, Math.max(320, width * 0.6))) }];
}

interface GenreMapProps {
  /** 0–1 through the playing plan, or null when this plan is not playing. */
  readonly position: number | null;
}

/**
 * The genre map: styles as stars placed by tempo and energy. Tap a spot for a
 * steady mix, or draw a path for the piece to travel along; a dot follows
 * playback with the mix it is hearing.
 */
export function GenreMap({ position }: GenreMapProps) {
  const { settings, update } = useStudioStore();
  const [box, { width, height }] = useMapSize();
  const svg = useRef<SVGSVGElement>(null);
  const layout = genreLayout();
  const [history, setHistory] = useState<PathState[]>([]);
  // The gesture lives in a ref: pointer moves can arrive faster than React re-renders.
  const gesture = useRef<ActiveGesture | null>(null);
  const [preview, setPreview] = useState<Gesture | null>(null);
  const [cursor, setCursor] = useState<MapPoint>({ x: 0.5, y: 0.5 });
  const [focused, setFocused] = useState(false);

  const drawn = settings.stylePath;
  const derived: MapKeyframe[] = drawn ? [] : pathKeyframes(
    settings.endMix ? [pointOfMix(settings.startMix), pointOfMix(settings.endMix)] : [pointOfMix(settings.startMix)],
  );
  const drawing = preview?.kind === "draw";
  const shown: readonly MapPoint[] = preview?.points ?? drawn ?? derived;
  const keyframes: readonly MapKeyframe[] = drawn ?? derived;
  const timeline = styleTimeline(settings);
  const playing = position !== null && keyframes.length > 0;
  const head = playing ? pointAt(keyframes, position) : null;
  const label = playing ? mixLabel(mixAt(timeline, position)) : null;

  const toPixels = (point: MapPoint) => ({ x: point.x * width, y: (1 - point.y) * height });
  const fromEvent = (event: PointerEvent<SVGElement>): MapPoint => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: clamp01((event.clientX - rect.left) / rect.width), y: clamp01(1 - (event.clientY - rect.top) / rect.height) };
  };

  const commit = (path: readonly MapKeyframe[] | null) => {
    const latest = useStudioStore.getState().settings;
    setHistory((past) => [...past.slice(-31), { stylePath: latest.stylePath, startMix: latest.startMix, endMix: latest.endMix }]);
    update(withStylePath(latest, path));
  };
  const undo = () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory((past) => past.slice(0, -1));
    update(previous);
  };

  // One pointer at a time, primary button only: a second finger must not
  // hijack the stroke, and a right-click must not drop a point.
  const begin = (event: PointerEvent<SVGElement>, next: Gesture) => {
    if (gesture.current || event.button !== 0) return;
    svg.current!.setPointerCapture(event.pointerId);
    gesture.current = { gesture: next, pointerId: event.pointerId, downX: event.clientX, downY: event.clientY };
    setPreview(next);
  };
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) =>
    begin(event, { kind: "draw", points: [fromEvent(event)], travel: 0 });
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const current = active.gesture;
    const point = fromEvent(event);
    const points = current.kind === "draw"
      ? [...current.points, point]
      : current.points.map((existing, index) => index === current.index ? point : existing);
    const travel = Math.max(current.travel, Math.hypot(event.clientX - active.downX, event.clientY - active.downY));
    const next: Gesture = { ...current, points, travel };
    gesture.current = { ...active, gesture: next };
    setPreview(next);
  };
  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!active || event.pointerId !== active.pointerId) return;
    gesture.current = null;
    setPreview(null);
    const path = finishGesture(active.gesture);
    if (path) commit(path);
  };
  const cancel = (event: PointerEvent<SVGSVGElement>) => {
    if (gesture.current?.pointerId !== event.pointerId) return;
    gesture.current = null;
    setPreview(null);
  };
  const startDrag = (event: PointerEvent<SVGElement>, index: number) => {
    if (!drawn) return;
    event.stopPropagation();
    begin(event, { kind: "drag", index, points: drawn.map(({ x, y }) => ({ x, y })), travel: 0 });
  };

  const arrowDelta = (event: KeyboardEvent): MapPoint | null => {
    const step = event.shiftKey ? BIG_STEP : STEP;
    switch (event.key) {
      case "ArrowLeft": return { x: -step, y: 0 };
      case "ArrowRight": return { x: step, y: 0 };
      case "ArrowUp": return { x: 0, y: step };
      case "ArrowDown": return { x: 0, y: -step };
      default: return null;
    }
  };
  const onMapKey = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.target !== svg.current) return;
    const delta = arrowDelta(event);
    if (delta) {
      event.preventDefault();
      setCursor({ x: clamp01(cursor.x + delta.x), y: clamp01(cursor.y + delta.y) });
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const path = appendKeyframe(drawn, cursor);
      if (path) commit(path);
    }
  };
  const onKeyframeKey = (event: KeyboardEvent<SVGGElement>, index: number) => {
    if (!drawn) return;
    const delta = arrowDelta(event);
    if (delta) {
      event.preventDefault();
      event.stopPropagation();
      const points = drawn.map(({ x, y }, at) => at === index ? { x: clamp01(x + delta.x), y: clamp01(y + delta.y) } : { x, y });
      commit(pathKeyframes(points));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      commit(drawn.length > 1 ? pathKeyframes(drawn.filter((_, at) => at !== index)) : null);
      svg.current?.focus();
    }
  };

  const line = shown.map((point) => { const pixel = toPixels(point); return `${pixel.x},${pixel.y}`; }).join(" ");
  const start = shown[0] ? toPixels(shown[0]) : null;
  const headPixel = head ? toPixels(head) : null;
  // Narrow (phone) maps crowd the stars, so labels shrink and pick a free side.
  const labelSize = width < 480 ? 11 : 12;
  const labels = placeLabels(styleIds.map((id) => ({ ...toPixels(layout[id]), text: styleProfiles[id].label })), width, height, labelSize);

  return (
    <section className="panel" aria-labelledby="styles-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">02 / Genre map</p>
          <h2 id="styles-title">Where the music travels</h2>
        </div>
        <div className="map-actions">
          <button type="button" className="secondary" onClick={undo} disabled={history.length === 0}>Undo</button>
          <button type="button" className="secondary" disabled={!drawn || drawn.length < 2}
            onClick={() => drawn && commit(drawn.slice(0, 1))}>Clear path</button>
        </div>
      </div>
      <p className="control-hint">
        Tap a spot to hold one sound, or draw a path: the piece travels along it from start to end.
        Slower styles sit left, more energetic ones higher up.
      </p>
      <div className="genre-map-box" ref={box}>
        <svg ref={svg} className={`genre-map${focused ? " focused" : ""}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`}
          role="application" tabIndex={0}
          aria-label={`Genre map. Arrow keys move the cursor, Enter adds a point to the path, up to ${MAX_KEYFRAMES}. Tab to a point to move it with the arrows or remove it with Delete.`}
          aria-describedby="genre-map-now"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onPointerCancel={cancel}
          onKeyDown={onMapKey} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
          <defs>
            {familyIds.map((family) => (
              <radialGradient key={family} id={`halo-${family}`}>
                <stop offset="0%" stopColor={familyColours[family]} stopOpacity="0.35" />
                <stop offset="100%" stopColor={familyColours[family]} stopOpacity="0" />
              </radialGradient>
            ))}
          </defs>
          <text x="10" y={height - 10} className="map-axis">slower</text>
          <text x={width - 10} y={height - 10} className="map-axis" textAnchor="end">faster →</text>
          <text x="10" y="18" className="map-axis">↑ more energy</text>
          {styleIds.map((id, index) => {
            const star = toPixels(layout[id]);
            const family = styleFamilies[id];
            const text = labels[index];
            return (
              <g key={id} className="map-star" aria-hidden="true">
                <circle cx={star.x} cy={star.y} r="26" fill={`url(#halo-${family})`} />
                <circle cx={star.x} cy={star.y} r="5" fill={familyColours[family]} />
                <text x={text.x} y={text.y} textAnchor={text.anchor} fontSize={labelSize}>{styleProfiles[id].label}</text>
              </g>
            );
          })}
          {shown.length > 1 && <polyline points={line} className={`map-path${drawn || preview ? "" : " derived"}`} />}
          {drawn && !drawing && (preview?.points ?? drawn).map((point, index) => {
            const pixel = toPixels(point);
            return (
              <g key={index} className="map-keyframe" role="button" tabIndex={0}
                aria-label={`Point ${index + 1} of ${drawn.length}: ${mixLabel(mixAtPoint(point))}`}
                onPointerDown={(event) => startDrag(event, index)} onKeyDown={(event) => onKeyframeKey(event, index)}>
                <circle cx={pixel.x} cy={pixel.y} r="16" className="hit" />
                <circle cx={pixel.x} cy={pixel.y} r="5" />
              </g>
            );
          })}
          {start && <circle cx={start.x} cy={start.y} r="7" className="map-start" />}
          {focused && (() => { const pixel = toPixels(cursor); return <circle cx={pixel.x} cy={pixel.y} r="10" className="map-cursor" />; })()}
          {headPixel && <circle cx={headPixel.x} cy={headPixel.y} r="9" className="map-playhead" data-testid="map-playhead" />}
        </svg>
      </div>
      <p className="map-now" id="genre-map-now" aria-live="polite">
        {label ? <>Now: <strong>{label}</strong></> : <>Start: {mixLabel(settings.startMix)}{settings.endMix && !(drawn?.length === 1) ? <> → end: {mixLabel(settings.endMix)}</> : null}</>}
      </p>
      <ul className="map-legend" aria-label="Genre families">
        {familyIds.filter((family) => styleIds.some((id) => styleFamilies[id] === family)).map((family) => (
          <li key={family}><span style={{ background: familyColours[family] }} />{familyLabels[family]}</li>
        ))}
      </ul>
      <details className="exact-mix">
        <summary>Exact mix</summary>
        <ol>
          {keyframes.map((keyframe, index) => (
            <li key={index}><span>{Math.round(keyframe.at * 100)}%</span> {mixLabel(mixAtPoint(keyframe))}</li>
          ))}
        </ol>
      </details>
    </section>
  );
}

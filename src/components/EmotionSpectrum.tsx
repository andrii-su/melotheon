import { useRef, useState, type PointerEvent } from "react";
import { emotionCurve } from "../domain/studio";
import {
  emotionDimensions, emotionPresets, journeyShapes, sampleCurve,
  type Emotion, type EmotionDimension, type EmotionPreset, type JourneyShape,
} from "../engine/emotion";
import { useStudioStore, type EmotionTarget } from "../state/studio-store";

const dimensionLabels: Record<EmotionDimension, [string, string, string]> = {
  valence: ["Valence", "Sad", "Happy"],
  arousal: ["Arousal", "Calm", "Excited"],
  tension: ["Tension", "Relaxed", "Suspense"],
  brightness: ["Brightness", "Dark", "Bright"],
  density: ["Density", "Sparse", "Busy"],
};

const shapeLabels: Record<JourneyShape, string> = {
  steady: "Hold the start", linear: "Glide to the end", arc: "Rise to a climax",
  wave: "Swing back and forth", return: "Go and come back",
};

const PAD = 220;

/** Valence/arousal pad with start and end points, extra axes, presets, and the journey between them. */
export function EmotionSpectrum() {
  const { settings, update, setEmotion } = useStudioStore();
  const [selected, setTarget] = useState<EmotionTarget>("start");
  // With a steady journey only the start point exists, whatever was selected before.
  const target: EmotionTarget = settings.shape === "steady" ? "start" : selected;
  const pad = useRef<SVGSVGElement>(null);
  const current = target === "start" ? settings.startEmotion : settings.endEmotion;
  const curve = emotionCurve(settings);
  const path = Array.from({ length: 33 }, (_, index) => sampleCurve(curve, index / 32))
    .map((point) => `${point.valence * PAD},${(1 - point.arousal) * PAD}`).join(" ");

  const moveTo = (event: PointerEvent<SVGSVGElement>, which: EmotionTarget) => {
    const box = pad.current!.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    const base = which === "start" ? settings.startEmotion : settings.endEmotion;
    setEmotion(which, {
      ...base,
      valence: clamp((event.clientX - box.left) / box.width),
      arousal: clamp(1 - (event.clientY - box.top) / box.height),
    });
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const box = pad.current!.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = 1 - (event.clientY - box.top) / box.height;
    const distance = (emotion: Emotion) => (emotion.valence - x) ** 2 + (emotion.arousal - y) ** 2;
    const nearest = settings.shape === "steady" || distance(settings.startEmotion) <= distance(settings.endEmotion) ? "start" : "end";
    setTarget(nearest);
    pad.current!.setPointerCapture(event.pointerId);
    moveTo(event, nearest);
  };

  return (
    <section className="panel" aria-labelledby="emotion-title">
      <p className="eyebrow">03 / Emotional journey</p>
      <h2 id="emotion-title">Emotion spectrum</h2>
      <div className="emotion-layout">
        <div className="pad-wrap">
          <svg ref={pad} className="emotion-pad" viewBox={`0 0 ${PAD} ${PAD}`} role="img"
            aria-label="Valence and arousal pad. Drag the start (S) and end (E) points."
            onPointerDown={onPointerDown}
            onPointerMove={(event) => { if (event.buttons === 1) moveTo(event, target); }}>
            <line x1={PAD / 2} y1="0" x2={PAD / 2} y2={PAD} className="axis" />
            <line x1="0" y1={PAD / 2} x2={PAD} y2={PAD / 2} className="axis" />
            <text x="6" y="14" className="quadrant">Tense</text>
            <text x={PAD - 6} y="14" className="quadrant" textAnchor="end">Joyful</text>
            <text x="6" y={PAD - 6} className="quadrant">Sad</text>
            <text x={PAD - 6} y={PAD - 6} className="quadrant" textAnchor="end">Calm</text>
            {settings.shape !== "steady" && <polyline points={path} className="journey" />}
            {(["start", "end"] as const).map((which) => {
              const point = which === "start" ? settings.startEmotion : settings.endEmotion;
              if (which === "end" && settings.shape === "steady") return null;
              return (
                <g key={which} className={`pad-point${target === which ? " selected" : ""}`}>
                  <circle cx={point.valence * PAD} cy={(1 - point.arousal) * PAD} r="11" />
                  <text x={point.valence * PAD} y={(1 - point.arousal) * PAD + 4} textAnchor="middle">{which === "start" ? "S" : "E"}</text>
                </g>
              );
            })}
          </svg>
          <label className="shape-select">
            Journey
            <select value={settings.promptCurve ? "prompt" : settings.shape}
              onChange={(event) => update({ shape: event.target.value as JourneyShape, promptCurve: null })}>
              {settings.promptCurve && <option value="prompt">From the prompt</option>}
              {journeyShapes.map((shape) => <option key={shape} value={shape}>{shapeLabels[shape]}</option>)}
            </select>
          </label>
        </div>
        <div className="emotion-controls">
          <div className="segmented" role="radiogroup" aria-label="Point to edit">
            {(["start", "end"] as const).map((which) => (
              <button key={which} type="button" role="radio" aria-checked={target === which}
                className={target === which ? "" : "secondary"} onClick={() => setTarget(which)}
                disabled={which === "end" && settings.shape === "steady"}>
                {which === "start" ? "Start" : "End"}
              </button>
            ))}
          </div>
          {emotionDimensions.map((dimension) => {
            const [label, low, high] = dimensionLabels[dimension];
            return (
              <div className="slider-control compact" key={dimension}>
                <label htmlFor={`emotion-${dimension}`}>{label} <output>{Math.round(current[dimension] * 100)}</output></label>
                <input id={`emotion-${dimension}`} type="range" min="0" max="100" value={Math.round(current[dimension] * 100)}
                  onChange={(event) => setEmotion(target, { ...current, [dimension]: Number(event.target.value) / 100 })} />
                <div className="range-labels"><span>{low}</span><span>{high}</span></div>
              </div>
            );
          })}
          <div className="examples" aria-label="Emotion presets">
            {(Object.keys(emotionPresets) as EmotionPreset[]).map((preset) => (
              <button key={preset} type="button" className="chip-button" onClick={() => setEmotion(target, emotionPresets[preset])}>{preset}</button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

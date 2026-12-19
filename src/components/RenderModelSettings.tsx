import { useEffect, useRef, useState } from "react";
import { fetchModels, formatGb, saveModelChoice, speedLabel, type ModelChoice, type ModelsReport } from "../services/models/render-models";
import { CopyCommand } from "./CopyCommand";

interface RenderModelSettingsProps {
  /** Any value that changes when the engine may have changed (its status): the report is read again. */
  readonly refreshKey: unknown;
}

const sameChoice = (a: ModelChoice, b: ModelChoice) => a.model === b.model && a.memoryBudgetGb === b.memoryBudgetGb;

/** Smallest memory budget offered (GB), matching the companion's limit. */
const MIN_BUDGET_GB = 4;

/**
 * Settings for local rendering: the memory budget and the weights
 * (quantisation), with the expected memory and speed of each. The companion
 * pre-selects a suggestion from this machine's memory. Saving switches to
 * downloaded weights, or shows the setup command that downloads them. Hidden
 * while the companion is not running.
 */
export function RenderModelSettings({ refreshKey }: RenderModelSettingsProps) {
  const [report, setReport] = useState<ModelsReport | null>(null);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Numbers each request, so an older answer arriving late never replaces a newer one. */
  const latest = useRef(0);

  /** Show `next`; the draft follows the saved choice unless the user has changed it. */
  const shown = useRef<ModelsReport | null>(null);
  function apply(next: ModelsReport) {
    const previous = shown.current;
    shown.current = next;
    setReport(next);
    setDraft((draftNow) => draftNow === null || (previous !== null && sameChoice(draftNow, previous.choice)) ? next.choice : draftNow);
  }

  useEffect(() => {
    const abort = new AbortController();
    const request = ++latest.current;
    fetchModels(abort.signal).then(
      (next) => { if (request === latest.current) apply(next); },
      // Not running (or a companion without settings): the section stays hidden.
      () => {
        if (request !== latest.current) return;
        shown.current = null;
        setReport(null);
      },
    );
    return () => abort.abort();
  }, [refreshKey]);

  if (!report || !draft) return null;
  const active = report.models.find((option) => option.id === report.active);
  const changed = !sameChoice(draft, report.choice) || !report.saved;

  async function save(choice: ModelChoice) {
    setSaving(true);
    setError(null);
    const request = ++latest.current;
    try {
      const next = await saveModelChoice(choice);
      if (request === latest.current) {
        shown.current = next;
        setReport(next);
        setDraft(next.choice);
      }
    } catch (failure) {
      if (request === latest.current) setError(failure instanceof Error ? failure.message : "The choice could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="render-models">
      <summary>Model and memory: {active ? active.label : "not set up yet"} · budget {report.choice.memoryBudgetGb} GB</summary>
      <p className="render-engine-hint">
        This machine has {report.memoryGb} GB of memory. Suggested: {report.models.find((option) => option.id === report.suggested.model)?.label}
        {" "}with a {report.suggested.memoryBudgetGb} GB budget.
      </p>
      <label className="render-models-budget">
        <span>Memory budget for rendering: {draft.memoryBudgetGb} GB</span>
        <input type="range" min={MIN_BUDGET_GB} max={Math.max(MIN_BUDGET_GB, report.memoryGb)} step={1} value={draft.memoryBudgetGb}
          onChange={(event) => setDraft({ ...draft, memoryBudgetGb: Number(event.target.value) })} />
      </label>
      <fieldset className="render-models-options">
        <legend>Weights (quantisation)</legend>
        {report.models.map((option) => {
          const fits = option.peakMemoryGb <= draft.memoryBudgetGb;
          return (
            <label key={option.id} className="render-models-option">
              <input type="radio" name="render-model" value={option.id} checked={draft.model === option.id}
                onChange={() => setDraft({ ...draft, model: option.id })} />
              <span>
                <strong>{option.label}</strong>
                {option.id === report.suggested.model && <em> suggested</em>}
                {option.id === report.active && <em> in use</em>}
                <br />
                ~{option.peakMemoryGb} GB while rendering · {speedLabel(option.relativeTime)} · download {formatGb(option.bytes)}
                {option.downloaded ? " (downloaded)" : ""}
                {!fits && <span className="render-models-warn"> · needs more than your budget: renders may swap and be slow</span>}
              </span>
            </label>
          );
        })}
      </fieldset>
      <p className="render-engine-hint">Memory and speed are estimates; the first render measures the real speed on this machine.</p>
      <div className="render-models-actions">
        <button type="button" disabled={saving || !changed} onClick={() => void save(draft)}>{saving ? "Saving…" : "Save"}</button>
        <button type="button" className="text-button" disabled={saving}
          onClick={() => setDraft(report.suggested)}>Use the suggestion</button>
      </div>
      {error && <p className="render-models-error" role="alert">{error}</p>}
      {report.saved && report.setupCommand && (
        <CopyCommand label="Download the chosen weights and switch to them (resumable):" command={report.setupCommand} />
      )}
      {report.saved && !report.setupCommand && active && <p className="render-engine-hint" role="status">Rendering with {active.label}.</p>}
    </details>
  );
}

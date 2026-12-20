import { useState } from "react";

/** A shell command with a button that copies it. */
export function CopyCommand({ command, label }: { readonly command: string; readonly label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard access (an insecure origin or a denied permission): the command stays selectable.
    }
  }
  return (
    <div className="render-engine-command">
      <span>{label}</span>
      <code>{command}</code>
      <button type="button" className="text-button" aria-label={`Copy: ${command}`} onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

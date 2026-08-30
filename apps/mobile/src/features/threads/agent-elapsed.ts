/**
 * Elapsed-time text for a subagent row/detail (mirrors web's AgentsPanel
 * elapsedBetween). Computed at render time from the fold's timestamps rather
 * than a self-ticking interval: the roster already re-renders on every new
 * activity, and a live agent updates at least once per tool call — a second
 * timer would just be a continuously repainting clock for no visible gain.
 */
export function formatAgentElapsed(startedAt: string, endIso: string | null): string | null {
  const start = Date.parse(startedAt);
  const end = endIso ? Date.parse(endIso) : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return null;
  }
  return formatElapsedSeconds(Math.max(0, (end - start) / 1000));
}

function formatElapsedSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) {
    return `${seconds}s`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours === 0) {
    return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  }
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
}

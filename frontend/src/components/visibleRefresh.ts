/** Calls `refresh` every `everyMs` while the page is visible, and at once on focus or when it becomes visible again. Returns the stop function. */
export function refreshWhileVisible(refresh: () => void, everyMs: number): () => void {
  const tick = () => {
    if (document.visibilityState === "visible") refresh();
  };
  const interval = window.setInterval(tick, everyMs);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", tick);
  return () => {
    window.clearInterval(interval);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", tick);
  };
}

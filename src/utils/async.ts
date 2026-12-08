/**
 * Yield one animation frame so the loading bar can paint between bakes.
 * Hidden tabs are throttled to ~1 fps by Chromium, so they skip the paint
 * wait and finish booting in the background.
 */
export function yieldFrame(): Promise<void> {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return Promise.resolve();
  }
  // Timers keep yielding even when Chromium throttles an occluded tab's rAF
  // to ~1 fps; the loading plate still paints between macrotasks.
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Update the Ghibli loading plate without touching game state. */
export function reportBootProgress(percent: number, label: string): void {
  const bar = document.querySelector('.loading-track i') as HTMLElement | null;
  const step = document.querySelector('.loading-step') as HTMLElement | null;
  const sub = document.querySelector('.loading-sub') as HTMLElement | null;
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  if (step) step.textContent = `${Math.min(100, Math.round(percent))}%`;
  if (sub) sub.textContent = label;
}

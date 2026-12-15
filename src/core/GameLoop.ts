export const FIXED_DT = 1 / 60;

/**
 * Fixed-step physics accumulator + variable-step render loop.
 * Raw dt is clamped to 50 ms so returning from a background tab never
 * launches the rover into orbit.
 */
export class GameLoop {
  private accumulator = 0;
  private lastTime = 0;
  private running = false;
  private rafId = 0;

  constructor(
    private readonly fixedUpdate: (dt: number) => void,
    private readonly render: (dt: number, elapsed: number, alpha: number) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    const rawDt = Math.min((now - this.lastTime) / 1000, 0.05);
    const elapsed = now / 1000;
    this.lastTime = now;
    this.accumulator += rawDt;

    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 5) {
      this.fixedUpdate(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === 5) this.accumulator = 0;

    // v1.3: expose the leftover fraction of the fixed step so rendering can
    // interpolate between the previous and current physics snapshots.
    const alpha = Math.min(1, Math.max(0, this.accumulator / FIXED_DT));
    this.render(rawDt, elapsed, alpha);
    this.rafId = requestAnimationFrame(this.tick);
  };
}

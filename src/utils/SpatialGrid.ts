/**
 * Zero-allocation spatial hash for static circular obstacles.
 * World is bucketed into 16 m cells; a query only touches the 3x3 neighbourhood
 * and reuses the caller's output array, so collision cost stays O(1) even with
 * thousands of props.
 */
export class SpatialGrid<T> {
  readonly cellSize: number;
  private cells = new Map<number, T[]>();

  constructor(cellSize = 16) {
    this.cellSize = cellSize;
  }

  private key(x: number, z: number): number {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    return ((cx & 0xffff) << 16) | (cz & 0xffff);
  }

  insert(x: number, z: number, item: T): void {
    const key = this.key(x, z);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push(item);
  }

  query(x: number, z: number, out: T[]): T[] {
    out.length = 0;
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cellX = (cx + dx) & 0xffff;
        const cellZ = (cz + dz) & 0xffff;
        const bucket = this.cells.get((cellX << 16) | cellZ);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) out.push(bucket[i]);
      }
    }
    return out;
  }

  clear(): void {
    this.cells.clear();
  }

  get size(): number {
    let total = 0;
    for (const bucket of this.cells.values()) total += bucket.length;
    return total;
  }
}

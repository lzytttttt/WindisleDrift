import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchGhibliToonMaterial } from '../shaders/ghibliToonPatch';

/** Shared 3-band toon ramp used by every v0.2 procedural prop. */
export function makeToonGradient(): THREE.Texture {
  const data = new Uint8Array([62, 128, 196, 255]);
  const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function makeToonVertexMaterial(gradient: THREE.Texture): THREE.MeshToonMaterial {
  return patchGhibliToonMaterial(
    new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient, vertexColors: true }),
  );
}

const _matrix = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();

/**
 * Accumulates low-poly geometry tinted per vertex, then merges it into a single
 * draw call. Used by SceneDetailsBuilder and the NPC models so dozens of tiny
 * hand-built parts stay inside the v0.2 draw-call budget.
 */
export class ColoredMeshBuilder {
  private parts: THREE.BufferGeometry[] = [];

  add(
    geo: THREE.BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void {
    _pos.set(x, y, z);
    _euler.set(rx, ry, rz);
    _quat.setFromEuler(_euler);
    _scale.set(sx, sy, sz);
    _matrix.compose(_pos, _quat, _scale);
    this.addMatrix(geo, color, _matrix);
  }

  addMatrix(geo: THREE.BufferGeometry, color: number, matrix: THREE.Matrix4): void {
    let g = geo.clone();
    if (!g.attributes.uv) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (g.index) g = g.toNonIndexed();
    g.applyMatrix4(matrix);
    g.normalizeNormals();
    const count = g.getAttribute('position').count;
    const c = new THREE.Color(color);
    const existing = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (existing) {
      // Respect a pre-baked AO gradient while still applying the part tint.
      for (let i = 0; i < count; i++) {
        existing.setXYZ(
          i,
          existing.getX(i) * c.r,
          existing.getY(i) * c.g,
          existing.getZ(i) * c.b,
        );
      }
      existing.needsUpdate = true;
    } else {
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    this.parts.push(g);
  }

  buildGeometry(): THREE.BufferGeometry | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts, false);
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    return merged;
  }

  build(material: THREE.Material): THREE.Mesh | null {
    const geo = this.buildGeometry();
    if (!geo) return null;
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo, material);
  }
}

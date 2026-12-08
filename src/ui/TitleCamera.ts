import * as THREE from 'three';

/**
 * Slow orbital title-screen camera over the live island. Kept separate so the
 * App entry only owns lifecycle and coordinators.
 */
export class TitleCamera {
  readonly look = new THREE.Vector3(24, 9.5, 28);
  private angle = 0;
  private camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  update(dt: number): void {
    this.angle += dt * 0.042;
    const radius = 148;
    this.camera.position.set(26 + Math.cos(this.angle) * radius, 52 + Math.sin(this.angle * 0.73) * 5.5, 38 + Math.sin(this.angle) * radius);
    this.look.set(24 + Math.sin(this.angle * 0.4) * 4, 9.5, 28);
    this.camera.fov = 47;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.look);
  }
}

import * as THREE from 'three';
import { WEATHER_DEFS } from '../config/v03Config';
import type { Engine } from '../core/Engine';
import { REGION_LABEL, REGION_POETIC, TIME_LABEL } from '../core/utils';import type { GameplayCoordinator } from './GameplayCoordinator';
import type { WorldCoordinator } from './WorldCoordinator';
import type { PhotoModeUI } from '../ui/PhotoModeUI';
import type { HudOverlay } from '../ui/HudOverlay';
import type { SaveManager } from '../utils/SaveManager';
import { exportPostcard } from '../utils/PostcardExporter';
import { TextureLibrary } from '../utils/TextureLibrary';

/** Screenshot / postcard download side effects, kept out of UICoordinator. */
export class CaptureActions {
  constructor(
    private engine: Engine,
    private world: WorldCoordinator,
    private gameplay: GameplayCoordinator,
    private photo: PhotoModeUI,
    private hud: HudOverlay,
    private save: SaveManager,
  ) {}

  takeScreenshot(): void {
    this.engine.render();
    const s = this.gameplay.physics.state;
    const pos = new THREE.Vector3(s.position.x, s.position.y, s.position.z);
    this.gameplay.postcards.capture(this.engine.camera, pos);
    this.gameplay.recordPhotoCapture();
    try {
      const dataUrl = this.engine.canvasElement.toDataURL('image/png');
      this.download(dataUrl, 'windisle-drift');
      this.hud.showHint('画面已定格 · 风会记得这一刻', 2.4);
    } catch (error) {
      console.warn('[Windisle Drift] screenshot failed', error);
      this.hud.showHint('这一刻没能留下，请再试一次', 2.4);
    }
  }

  exportPostcard(): void {
    try {
      this.engine.render();
      const s = this.gameplay.physics.state;
      this.gameplay.recordPhotoCapture();
      const dataUrl = exportPostcard({
        source: this.engine.canvasElement,
        filter: this.photo.currentFilter,
        region: REGION_LABEL[s.currentRegion],
        regionPoetic: REGION_POETIC[s.currentRegion],
        weather: WEATHER_DEFS[this.world.weatherSystem.weather].name,
        time: TIME_LABEL[this.world.sky.timeOfDay],
        paperGrain: this.save.data.paperGrain,
        paperImage: TextureLibrary.paperImage,
      });
      if (!dataUrl) {
        this.hud.showHint('明信片暂时没有印出来，请再试一次', 2.4);
        return;
      }
      this.download(dataUrl, 'windisle-postcard');
      this.hud.showHint('纪念明信片已导出 · 带着朱红邮戳寄给夏天', 3.2);
    } catch (error) {
      console.warn('[Windisle postcard] export failed', error);
      this.hud.showHint('明信片暂时没有印出来，请再试一次', 2.4);
    }
  }

  private download(dataUrl: string, prefix: string): void {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${prefix}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}

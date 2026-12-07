import GUI from 'lil-gui';
import { DEBUG_TUNING } from '../config/worldConfig';
import type { Engine } from '../core/Engine';
import type { SkyAndWeather } from '../world/SkyAndWeather';
import type { TimeOfDay } from '../core/types';

interface DebugStats {
  fps: number;
  drawCalls: number;
  triangles: number;
}

interface DebugActions {
  setTime: (time: TimeOfDay) => void;
  togglePhoto?: () => void;
}/**
 * lil-gui live tuning surface (toggle with `~`): wind, waves, exposure,
 * bloom, time flow, time-of-day shortcuts and live renderer statistics.
 */
export class DebugPanel {
  readonly gui: GUI;
  private stats: DebugStats = { fps: 0, drawCalls: 0, triangles: 0 };
  private frames = 0;
  private statsTimer = 0;
  private auto = { autoCycle: true };
  private engine: Engine;
  private visible = false;

  constructor(engine: Engine, sky: SkyAndWeather, actions: DebugActions) {
    this.engine = engine;
    this.gui = new GUI({ title: '风屿晴航 · 调试 (~)', width: 286 });
    this.gui.hide();

    const world = this.gui.addFolder('世界与风');
    world.add(DEBUG_TUNING, 'grassWind', 0.2, 2.2, 0.01).name('草浪强度');
    world.add(DEBUG_TUNING, 'flowerWind', 0.2, 2.2, 0.01).name('花海风幅');
    world.add(DEBUG_TUNING, 'waveHeight', 0.2, 2.0, 0.01).name('海浪高度');
    world.add(DEBUG_TUNING, 'timeFlow', 0.2, 4.0, 0.1).name('昼夜流速');
    world.add(this.auto, 'autoCycle').name('自动昼夜（8 分钟）').onChange((v: boolean) => {
      sky.autoCycle = v;
    });

    const look = this.gui.addFolder('画面');
    look
      .add(DEBUG_TUNING, 'exposure', 0.55, 1.8, 0.01)
      .name('曝光')
      .onChange((v: number) => engine.setExposure(v));
    look
      .add(DEBUG_TUNING, 'bloomStrength', 0, 0.9, 0.01)
      .name('Bloom 强度')
      .onChange((v: number) => engine.setBloom(v));

    const time = this.gui.addFolder('四时段');
    time.add({ dawn: () => actions.setTime('DAWN') }, 'dawn').name('晨曦');
    time.add({ noon: () => actions.setTime('NOON') }, 'noon').name('晴昼');
    time.add({ golden: () => actions.setTime('GOLDEN') }, 'golden').name('金昏');
    time.add({ night: () => actions.setTime('NIGHT') }, 'night').name('星夜');

    const monitor = this.gui.addFolder('性能监视');
    monitor.add(this.stats, 'fps').name('FPS').disable().listen();
    monitor.add(this.stats, 'drawCalls').name('Draw Calls').disable().listen();
    monitor.add(this.stats, 'triangles').name('三角面').disable().listen();
    monitor.open();

    if (actions.togglePhoto) {
      const photo = this.gui.addFolder('相机');
      photo.add({ toggle: () => actions.togglePhoto?.() }, 'toggle').name('拍照模式 (P)');
    }
  }

  toggle(): boolean {
    this.visible = !this.visible;
    if (this.visible) this.gui.show();
    else this.gui.hide();
    return this.visible;
  }

  update(dt: number): void {
    this.frames++;
    this.statsTimer += dt;
    if (this.statsTimer >= 0.5) {
      this.stats.fps = Math.round(this.frames / this.statsTimer);
      this.stats.drawCalls = this.engine.drawCalls;
      this.stats.triangles = this.engine.triangles;
      this.frames = 0;
      this.statsTimer = 0;
    }
  }
}

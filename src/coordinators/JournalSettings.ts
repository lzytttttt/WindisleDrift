import type { QualityLevel, TimeOfDay, WeatherType } from '../core/types';
import type { JournalSettingsAdapter } from '../ui/TravelJournalUI';
import { saveFileName } from '../gameplay/SavePortability';
import type { AppContext } from './AppContext';
import type { WorldCoordinator } from './WorldCoordinator';

export interface JournalSettingsHooks {
  applyQuality: (quality: QualityLevel) => void;
  toggleMusic: (enabled: boolean) => void;
  applyPaperGrain: (value: number) => void;
  startCelebration: () => void;
  startFinale: () => boolean;
  isFinaleUnlocked: () => boolean;
}

/** Builds the G-key settings adapter without bloating UICoordinator. */
export function createJournalSettings(
  ctx: AppContext,
  world: WorldCoordinator,
  hooks: JournalSettingsHooks,
): JournalSettingsAdapter {
  return {
    getQuality: () => ctx.save.data.quality,
    setQuality: (quality) => hooks.applyQuality(quality),
    getMusicEnabled: () => ctx.music.enabled,
    setMusicEnabled: (enabled) => hooks.toggleMusic(enabled),
    getMusicVolume: () => ctx.music.currentVolume,
    setMusicVolume: (volume) => {
      ctx.music.setVolume(volume);
      ctx.save.setMusicVolume(volume);
    },
    getSfxVolume: () => ctx.audio.currentSfxVolume,
    setSfxVolume: (volume) => {
      ctx.audio.setSfxVolume(volume);
      ctx.save.setSfxVolume(volume);
    },
    isMuted: () => ctx.audio.isMuted,
    setMuted: (muted) => {
      ctx.audio.setMuted(muted);
      ctx.events.emit('mute-changed', { muted });
    },
    getWeather: () => world.weatherSystem.weather,
    setWeather: (weather: WeatherType) => world.weatherSystem.setWeather(weather),
    getTime: () => world.sky.timeOfDay,
    setTime: (time: TimeOfDay) => world.sky.setTime(time),
    getWeatherAuto: () => world.weatherSystem.autoCycle,
    setWeatherAuto: (enabled) => {
      world.weatherSystem.autoCycle = enabled;
      ctx.save.setWeatherAuto(enabled);
    },
    getPaperGrain: () => ctx.save.data.paperGrain,
    setPaperGrain: (value) => {
      ctx.save.setPaperGrain(value);
      hooks.applyPaperGrain(value);
    },
    onReplayCelebration: () => hooks.startCelebration(),
    isFinaleUnlocked: () => hooks.isFinaleUnlocked(),
    onStartFinale: () => {
      hooks.startFinale();
    },
    exportSave: () => ({
      fileName: saveFileName(),
      text: ctx.save.exportSaveJson(),
    }),
    importSaveText: (rawText) => ctx.save.importSaveJson(rawText),
    resetSave: () => ctx.save.resetJourney(),
  };
}

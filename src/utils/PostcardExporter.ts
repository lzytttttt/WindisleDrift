import type { PhotoFilterDef } from '../config/v04Config';

export interface PostcardExportOptions {
  source: HTMLCanvasElement;
  filter: PhotoFilterDef;
  region: string;
  regionPoetic: string;
  weather: string;
  time: string;
  /** v0.6: 0..0.18 cold-press paper strength, mirrored from the journal setting. */
  paperGrain?: number;
  paperImage?: HTMLImageElement | null;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const sw = source.width;
  const sh = source.height;
  const scale = Math.max(w / sw, h / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(source, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function paintPaperGrain(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  strength: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  if (!image.complete || image.naturalWidth === 0 || !Number.isFinite(strength) || strength <= 0) {
    return;
  }
  try {
    const pattern = ctx.createPattern(image, 'repeat');
    if (!pattern) return;
    if (typeof pattern.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
      const tile = 512 / image.naturalWidth;
      pattern.setTransform(new DOMMatrix([tile, 0, 0, tile, 0, 0]));
    }
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = Math.min(0.18, strength);
    ctx.fillStyle = pattern;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  } catch (error) {
    // Paper grain is decorative: never let it break the postcard export.
    console.warn('[Windisle Drift] paper grain overlay skipped', error);
  }
}

/**
 * V4.6: compose a Ghibli storybook postcard from the current frame:
 * warm-white wide frame, region calligraphy, weather/time imprint, film grain
 * and a ruby postmark. 100% local Canvas, no assets, no network.
 */
export function exportPostcard(options: PostcardExportOptions): string {
  const width = 1800;
  const height = 2000;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // warm cotton-paper card
  ctx.fillStyle = '#f6efdf';
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 5000; i++) {
    const a = 0.012 + Math.random() * 0.022;
    ctx.fillStyle = `rgba(112, 88, 58, ${a})`;
    ctx.fillRect(Math.random() * width, Math.random() * height, 1.4, 1.4);
  }
  ctx.globalCompositeOperation = 'source-over';

  const margin = 106;
  const imageX = margin;
  const imageY = 210;
  const imageW = width - margin * 2;
  const imageH = 1180;

  // soft shadow under the print
  ctx.save();
  ctx.shadowColor = 'rgba(72, 48, 26, 0.26)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#fffaf0';
  roundRect(ctx, imageX - 18, imageY - 18, imageW + 36, imageH + 36, 6);
  ctx.fill();
  ctx.restore();

  // photo with selected film look
  ctx.save();
  roundRect(ctx, imageX, imageY, imageW, imageH, 3);
  ctx.clip();
  ctx.filter = options.filter.css === 'none' ? 'none' : options.filter.css;
  fitCover(ctx, options.source, imageX, imageY, imageW, imageH);
  ctx.filter = 'none';

  // tint wash
  ctx.fillStyle = options.filter.tint;
  ctx.fillRect(imageX, imageY, imageW, imageH);

  // vignette
  if (options.filter.vignette > 0) {
    const vignette = ctx.createRadialGradient(
      imageX + imageW / 2,
      imageY + imageH / 2,
      imageW * 0.3,
      imageX + imageW / 2,
      imageY + imageH / 2,
      imageW * 0.72,
    );
    vignette.addColorStop(0, 'rgba(38, 28, 18, 0)');
    vignette.addColorStop(1, `rgba(38, 28, 18, ${options.filter.vignette})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(imageX, imageY, imageW, imageH);
  }

  // film grain
  if (options.filter.grain > 0) {
    const count = Math.floor(imageW * imageH * options.filter.grain * 0.02);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 0.08;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,245,220,${a})` : `rgba(60,45,30,${a})`;
      ctx.fillRect(imageX + Math.random() * imageW, imageY + Math.random() * imageH, 1.2, 1.2);
    }
  }
  ctx.restore();

  // hairline brass frame
  ctx.strokeStyle = 'rgba(176, 132, 74, 0.72)';
  ctx.lineWidth = 3;
  roundRect(ctx, imageX - 8, imageY - 8, imageW + 16, imageH + 16, 4);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 250, 238, 0.8)';
  ctx.lineWidth = 2;
  roundRect(ctx, imageX + 6, imageY + 6, imageW - 12, imageH - 12, 2);
  ctx.stroke();

  // letterpress masthead
  ctx.fillStyle = 'rgba(64, 82, 70, 0.82)';
  ctx.font = '600 28px "Songti SC", "STSong", "SimSun", serif';
  ctx.textAlign = 'left';
  ctx.fillText('WINDISLE DRIFT · 风 屿 晴 航', margin, 126);
  ctx.fillStyle = 'rgba(112, 90, 62, 0.6)';
  ctx.font = '20px "Songti SC", "STSong", serif';
  ctx.fillText('一张从风里寄出的纪念明信片', margin, 164);
  ctx.textAlign = 'right';
  ctx.font = '600 21px "Songti SC", "STSong", serif';
  ctx.fillStyle = 'rgba(142, 76, 58, 0.78)';
  ctx.fillText('晴风列岛 · 夏日晴空', width - margin, 156);

  // region title
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(45, 64, 57, 0.9)';
  ctx.font = '600 78px "Songti SC", "STSong", "SimSun", serif';
  ctx.fillText(options.region, margin, 1500);

  // poetic line
  ctx.fillStyle = 'rgba(82, 100, 82, 0.78)';
  ctx.font = '34px "Songti SC", "STSong", serif';
  ctx.fillText(options.regionPoetic, margin, 1572);

  // thin rule
  ctx.strokeStyle = 'rgba(142, 112, 74, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(margin, 1616);
  ctx.lineTo(width - margin - 360, 1616);
  ctx.stroke();

  // weather / time imprint
  ctx.font = '30px "Songti SC", "STSong", serif';
  ctx.fillStyle = 'rgba(96, 92, 70, 0.8)';
  ctx.fillText(`${options.weather}   ·   ${options.time}`, margin, 1682);
  ctx.font = '22px "Songti SC", "STSong", serif';
  ctx.fillStyle = 'rgba(120, 105, 82, 0.55)';
  ctx.fillText(' photographed somewhere between the mountain and the sea ', margin, 1734);

  // stamp block
  const stampX = width - 336;
  const stampY = 1392;
  ctx.save();
  ctx.translate(stampX, stampY);
  ctx.rotate(-0.055);
  ctx.strokeStyle = 'rgba(181, 70, 58, 0.82)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 112, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 88, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(181, 70, 58, 0.9)';
  ctx.textAlign = 'center';
  ctx.font = '600 30px "Songti SC", "STSong", serif';
  ctx.fillText('风屿晴航', 0, -20);
  ctx.font = '600 21px "Songti SC", "STSong", serif';
  ctx.fillText('WINDISLE', 0, 16);
  ctx.fillText('DRIFT', 0, 44);
  ctx.font = '17px "Songti SC", "STSong", serif';
  const date = new Date();
  ctx.fillText(
    `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`,
    0,
    78,
  );
  ctx.restore();

  // ruby cancellation waves beside the postmark
  ctx.strokeStyle = 'rgba(181, 70, 58, 0.38)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    for (let x = 0; x <= 250; x += 6) {
      const y = 1530 + i * 14 + Math.sin(x * 0.09 + i) * 4;
      if (x === 0) ctx.moveTo(width - 680 + x, y);
      else ctx.lineTo(width - 680 + x, y);
    }
    ctx.stroke();
  }

  // bottom signature
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(92, 78, 58, 0.48)';
  ctx.font = '18px "Songti SC", "STSong", serif';
  ctx.fillText('GENERATED IN-BROWSER · NO EXTERNAL ASSETS', margin, height - 80);
  ctx.textAlign = 'right';
  ctx.font = '600 20px "Songti SC", "STSong", serif';
  ctx.fillStyle = 'rgba(181, 70, 58, 0.62)';
  ctx.fillText('· 风把这一刻留了下来 ·', width - margin, height - 80);

  // inner frame
  ctx.strokeStyle = 'rgba(142, 112, 74, 0.34)';
  ctx.lineWidth = 2;
  roundRect(ctx, 38, 38, width - 76, height - 76, 10);
  ctx.stroke();

  // v0.6: a whisper of cold-press watercolour paper over the whole print
  if (options.paperImage && (options.paperGrain ?? 0) > 0) {
    paintPaperGrain(ctx, options.paperImage, (options.paperGrain ?? 0) * 0.72, 0, 0, width, height);
  }

  return canvas.toDataURL('image/png');
}

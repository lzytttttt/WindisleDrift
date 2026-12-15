import * as THREE from 'three';

function canvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function woodBackground(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#8b5e3c');
  grad.addColorStop(0.45, '#a9744c');
  grad.addColorStop(1, '#7b4e31');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.16;
  ctx.strokeStyle = '#3f2a1b';
  ctx.lineWidth = 2;
  for (let i = 0; i < 22; i++) {
    ctx.beginPath();
    const y = (i / 22) * h + Math.sin(i * 1.7) * 6;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y + 5, w * 0.7, y - 4, w, y + 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#5b3a24';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, w - 12, h - 12);
}

export const TOWN_ATLAS_SIZE = 1024;

/** UV source rectangles (pixels from top-left) inside the town sign atlas. */
export const TOWN_SIGN_CELLS = {
  townHall: { x: 0, y: 0, w: 512, h: 256 },
  bakery: { x: 512, y: 0, w: 512, h: 256 },
  bookshop: { x: 0, y: 256, w: 512, h: 256 },
  teahouse: { x: 512, y: 256, w: 512, h: 256 },
  gate: { x: 0, y: 512, w: 512, h: 256 },
  clock: { x: 512, y: 512, w: 512, h: 512 },
} as const;

export type TownSignCellKey = keyof typeof TOWN_SIGN_CELLS;

/**
 * v1.3 single-canvas town sign atlas: four shop signs, the gate plaque and
 * the clock tower dial all share one texture and therefore one DrawCall.
 */
export function makeTownSignAtlasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TOWN_ATLAS_SIZE;
  canvas.height = TOWN_ATLAS_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, TOWN_ATLAS_SIZE, TOWN_ATLAS_SIZE);

  const drawPlaque = (
    cell: { x: number; y: number; w: number; h: number },
    bg: string,
    border: string,
    ink: string,
    title: string,
    sub: string,
    accent: string,
  ): void => {
    const { x, y, w, h } = cell;
    ctx.save();
    ctx.fillStyle = border;
    ctx.beginPath();
    ctx.roundRect(x + 6, y + 6, w - 12, h - 12, 24);
    ctx.fill();
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(x + 18, y + 18, w - 36, h - 36, 16);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(x + 28, y + 28, w - 56, h - 56, 11);
    ctx.stroke();
    // corner ornaments
    ctx.fillStyle = accent;
    for (const [ox, oy] of [
      [40, 40],
      [w - 40, 40],
      [40, h - 40],
      [w - 40, h - 40],
    ] as [number, number][]) {
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.font = '600 66px "Songti SC", "STSong", "Microsoft YaHei", serif';
    ctx.fillText(title, x + w / 2, y + h * 0.44);
    ctx.font = '500 22px "Georgia", "Times New Roman", serif';
    ctx.fillStyle = accent;
    ctx.fillText(sub, x + w / 2, y + h * 0.72);
    ctx.restore();
  };

  drawPlaque(
    TOWN_SIGN_CELLS.townHall,
    '#f8eedb',
    '#7a5234',
    '#5b3a25',
    '钟楼镇公所',
    'WINDISLE TOWN HALL',
    '#c58f45',
  );
  drawPlaque(
    TOWN_SIGN_CELLS.bakery,
    '#fff3da',
    '#b85a3e',
    '#7f3c2a',
    '麦穗面包房',
    'MUGI BAKERY · FRESH DAILY',
    '#d98b45',
  );
  drawPlaque(
    TOWN_SIGN_CELLS.bookshop,
    '#eef3e2',
    '#3c6d58',
    '#2f5546',
    '风铃书店',
    'BOOKS & DRIED FLOWERS',
    '#c58f45',
  );
  drawPlaque(
    TOWN_SIGN_CELLS.teahouse,
    '#e8f6f2',
    '#2f6775',
    '#204d59',
    '海风茶屋',
    'SEA BREEZE TEA ROOM',
    '#d6a04c',
  );
  drawPlaque(
    TOWN_SIGN_CELLS.gate,
    '#fff7e4',
    '#8a5d38',
    '#653d24',
    '晴风小镇',
    'WINDISLE TOWN · EST. 1898',
    '#c05240',
  );

  // ---- clock dial cell (512 x 512, top-left 512, 512) ---------------------
  {
    const { x, y, w, h } = TOWN_SIGN_CELLS.clock;
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.save();
    ctx.fillStyle = '#4f6f78';
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, w - 8, h - 8, 28);
    ctx.fill();
    ctx.strokeStyle = '#c79a4b';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.roundRect(x + 12, y + 12, w - 24, h - 24, 22);
    ctx.stroke();
    ctx.fillStyle = '#fff8e8';
    ctx.beginPath();
    ctx.arc(cx, cy, 214, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c79a4b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 202, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#8c6b43';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 174, 0, Math.PI * 2);
    ctx.stroke();
    // 60 minute ticks, thicker every fifth
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const major = i % 5 === 0;
      const r0 = major ? 164 : 178;
      const r1 = 196;
      ctx.strokeStyle = major ? '#5a4634' : '#a38b6a';
      ctx.lineWidth = major ? 7 : 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.fillStyle = '#5a4634';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labels: [number, string][] = [
      [0, 'XII'],
      [3, 'III'],
      [6, 'VI'],
      [9, 'IX'],
    ];
    ctx.font = '600 44px "Georgia", "Times New Roman", serif';
    for (const [hour, label] of labels) {
      const a = (hour / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.fillText(label, cx + Math.cos(a) * 140, cy + Math.sin(a) * 140);
    }
    ctx.fillStyle = '#c79a4b';
    ctx.beginPath();
    ctx.arc(cx, cy, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = canvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

/** Hand-painted station timetable board: 「晴风林口」. */
export function makeStationTimetableTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  woodBackground(ctx, 384, 512);

  ctx.fillStyle = '#fff8e8';
  ctx.beginPath();
  ctx.roundRect(28, 28, 328, 456, 18);
  ctx.fill();
  ctx.strokeStyle = '#d9c9a8';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#7a3f2b';
  ctx.font = '600 40px "Songti SC", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.fillText('晴风林口', 192, 92);
  ctx.font = '500 17px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillStyle = '#9b6b4b';
  ctx.fillText('WINDISLE  ·  FOREST STOP', 192, 122);

  ctx.strokeStyle = '#b98d63';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(52, 142);
  ctx.lineTo(332, 142);
  ctx.stroke();

  const stops = [
    ['风起花海', '06:20', '09:40', '14:10'],
    ['林雾溪谷', '06:55', '10:15', '14:45'],
    ['白雪云顶', '07:30', '10:50', '15:20'],
    ['星潮海峡', '08:05', '11:25', '15:55'],
    ['星潮孤岛', '08:40', '12:00', '16:30'],
  ];
  ctx.textAlign = 'left';
  for (let i = 0; i < stops.length; i++) {
    const y = 190 + i * 52;
    ctx.fillStyle = '#5b4635';
    ctx.font = '500 21px "Songti SC", "Microsoft YaHei", serif';
    ctx.fillText(stops[i][0], 58, y);
    ctx.fillStyle = '#a15c45';
    ctx.font = '400 17px "Songti SC", "Microsoft YaHei", serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${stops[i][1]}  ${stops[i][2]}  ${stops[i][3]}`, 326, y);
    ctx.textAlign = 'left';
    ctx.strokeStyle = '#e2d3b7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(56, y + 16);
    ctx.lineTo(328, y + 16);
    ctx.stroke();
  }

  ctx.fillStyle = '#8a6a4c';
  ctx.font = '400 14px "Songti SC", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.fillText('慢车 · 海边小站 · 风会等你', 192, 462);
  return canvasTexture(canvas);
}

/** Three-way wooden fingerpost: station / cloud peak / strait. */
export function makeSignpostTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  woodBackground(ctx, 512, 512);

  ctx.fillStyle = '#fff5dd';
  ctx.beginPath();
  ctx.roundRect(24, 24, 464, 464, 22);
  ctx.fill();
  ctx.strokeStyle = '#ceb284';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#7b4a31';
  ctx.font = '600 30px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillText('晴 风 路 口', 256, 82);

  const rows = [
    { icon: '←', name: '林间车站', sub: 'FOREST STOP', y: 176, color: '#b45b43' },
    { icon: '↑', name: '白雪云顶', sub: 'CLOUD PEAK', y: 282, color: '#4c7fae' },
    { icon: '↓', name: '星潮海峡', sub: 'STARLIGHT SEA', y: 388, color: '#4d8e74' },
  ];
  for (const row of rows) {
    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.roundRect(46, row.y - 44, 420, 84, 16);
    ctx.fill();
    ctx.fillStyle = '#fff9ea';
    ctx.font = '600 42px "Songti SC", "Microsoft YaHei", serif';
    ctx.textAlign = 'left';
    ctx.fillText(row.icon, 70, row.y + 14);
    ctx.font = '600 31px "Songti SC", "Microsoft YaHei", serif';
    ctx.fillText(row.name, 136, row.y + 6);
    ctx.font = '500 14px "Songti SC", "Microsoft YaHei", serif';
    ctx.globalAlpha = 0.78;
    ctx.fillText(row.sub, 138, row.y + 28);
    ctx.globalAlpha = 1;
  }
  return canvasTexture(canvas);
}

/** White half-submerged railway stop sign at the end of the sea track. */
export function makeRailwaySignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#eef3ef';
  ctx.beginPath();
  ctx.roundRect(8, 8, 496, 240, 18);
  ctx.fill();
  ctx.strokeStyle = '#8ca0a0';
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.strokeStyle = '#c65f4f';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(40, 196);
  ctx.lineTo(472, 196);
  ctx.stroke();
  ctx.fillStyle = '#3f5654';
  ctx.textAlign = 'center';
  ctx.font = '600 86px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillText('星 潮 驿', 256, 132);
  ctx.fillStyle = '#7b8d89';
  ctx.font = '500 22px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillText('STARLIGHT  HALT  ·  海面慢车', 256, 172);
  return canvasTexture(canvas);
}

/** Tiny luminous envelope above the red postbox. */
export function makeEnvelopeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  const glow = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  glow.addColorStop(0, 'rgba(255,241,182,0.95)');
  glow.addColorStop(0.55, 'rgba(255,214,120,0.35)');
  glow.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#fff8e3';
  ctx.strokeStyle = '#d7a75c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(30, 40, 68, 46, 5);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(32, 42);
  ctx.lineTo(64, 66);
  ctx.lineTo(96, 42);
  ctx.stroke();
  return canvasTexture(canvas);
}

/** Red hand-carved postcard stamp; returned as a DOM-friendly data URL. */
export function makePostcardStampDataUrl(title: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  ctx.rotate(-0.12);
  ctx.strokeStyle = 'rgba(190,72,57,0.86)';
  ctx.fillStyle = 'rgba(190,72,57,0.08)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  const petals = 36;
  for (let i = 0; i <= petals; i++) {
    const a = (i / petals) * Math.PI * 2;
    const r = 104 + Math.sin(i * 3.1) * 3;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 88, 0, Math.PI * 2);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(190,72,57,0.9)';
  ctx.font = '600 26px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillText('晴风纪念', 0, -40);
  ctx.font = '600 22px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillText(title.slice(0, 6), 0, 2);
  ctx.font = '500 15px "Songti SC", "Microsoft YaHei", serif';
  ctx.fillText('WINDISLE DRIFT', 0, 40);
  ctx.fillText('v0.2', 0, 62);
  return canvas.toDataURL('image/png');
}

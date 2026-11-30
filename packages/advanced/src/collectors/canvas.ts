/* eslint-disable @typescript-eslint/no-explicit-any */
import { sha256 } from '@fingerprint/core';
import type { Collector } from './types';

/** Fixed canvas size in backing pixels: never derived from devicePixelRatio, zoom or CSS. */
const W = 300;
const H = 80;

function render(): { url: string; blank: boolean; geometry: string; text: string } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;

  // Geometry layer
  ctx.globalCompositeOperation = 'multiply';
  for (const [color, x, y] of [
    ['#f2f', 40, 40],
    ['#2ff', 80, 40],
    ['#ff2', 60, 70],
  ] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 30, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#f9c';
  ctx.arc(60, 60, 60, 0, Math.PI * 2, true);
  ctx.arc(60, 60, 20, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  const geometry = canvas.toDataURL();

  // Text layer: emoji + mixed fonts expose the platform's font rasteriser and emoji set
  ctx.globalCompositeOperation = 'source-over';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#f60';
  ctx.fillRect(125, 1, 62, 20);
  ctx.fillStyle = '#069';
  ctx.font = '14px serif'; // generic families only: webfonts that are still loading cannot change the result
  ctx.fillText('Cwm fjordbank glyphs vext quiz, \u{1F603}\u{1F9EC}', 2, 15);
  ctx.fillStyle = 'rgba(102, 204, 0, 0.7)';
  ctx.font = '24px sans-serif';
  ctx.fillText('Cwm fjordbank glyphs vext quiz, \u{1F603}', 4, 45);
  const url = canvas.toDataURL();

  const px = ctx.getImageData(0, 0, W, H).data;
  let blank = true;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] !== 0) {
      blank = false;
      break;
    }
  }
  return { url, blank, geometry, text: url };
}

/** Keep only what is reproducible. Noisy renders (two identical draws differ) contribute a marker, never a hash. */
export function canvasFingerprint(v: any): unknown {
  if (!v || v.supported === false) return v ? { supported: false } : undefined;
  if (v.randomized) return { supported: true, randomized: true };
  return { supported: true, hash: v.hash, geometryHash: v.geometryHash, blank: v.blank };
}

let inflight: Promise<unknown> | null = null;

async function collect(): Promise<unknown> {
  let a: ReturnType<typeof render>;
  try {
    a = render();
  } catch {
    return { supported: false };
  }
  if (!a) return { supported: false };
  let b: ReturnType<typeof render> = null;
  try {
    b = render();
  } catch {
    /* second draw is only used for noise detection */
  }
  // Rendering the same scene twice must give identical bytes. If not, the browser injects noise
  // (Firefox RFP, anti-detect browsers, extensions). Per-session farbling (Brave) is identical
  // within a session and cannot be told apart here.
  const randomized = !!b && a.url !== b.url;
  return {
    supported: true,
    hash: await sha256(a.url),
    geometryHash: await sha256(a.geometry),
    blank: a.blank,
    randomized,
  };
}

export const canvas: Collector = {
  id: 'canvas',
  stable: true,
  bits: 9,
  fingerprint: canvasFingerprint,
  run() {
    // Concurrent calls share one run.
    inflight ??= collect().finally(() => {
      inflight = null;
    });
    return inflight;
  },
};

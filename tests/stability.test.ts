import { describe, expect, it } from 'vitest';
import { screenKey } from '../packages/core/src/screen';

// Chrome's zoom steps. The browser multiplies devicePixelRatio by the zoom factor and divides
// screen.width/height (CSS px) by it, rounding to an integer.
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const SCREENS: [number, number, number][] = [
  // physical width, physical height, OS scale factor
  [1280, 720, 1],
  [1366, 768, 1],
  [1440, 900, 1],
  [1536, 864, 1],
  [1600, 900, 1],
  [1920, 1080, 1],
  [1920, 1080, 1.25],
  [1920, 1200, 1.5],
  [2560, 1440, 1],
  [2560, 1600, 2],
  [2880, 1800, 2],
  [2256, 1504, 1.5],
  [3024, 1964, 2],
  [3840, 2160, 1.5],
  [3840, 2160, 2],
];

describe('screenKey', () => {
  it('is invariant under browser zoom on desktop', () => {
    for (const [pw, ph, scale] of SCREENS) {
      const base = screenKey(pw / scale, ph / scale, scale, 24, 'desktop');
      for (const z of ZOOMS) {
        const dpr = scale * z;
        // Blink rounds; floor/ceil (error up to a whole DPR) are checked for realistic zooms too.
        for (const r of dpr <= 2.5 ? [Math.round, Math.floor, Math.ceil] : [Math.round]) {
          const key = screenKey(r(pw / dpr), r(ph / dpr), dpr, 24, 'desktop');
          expect(key, `${pw}x${ph}@${scale} zoom ${z} (${r.name})`).toEqual(base);
        }
      }
    }
  });

  it('is invariant under rotation', () => {
    expect(screenKey(390, 844, 3, 24, 'mobile')).toEqual(screenKey(844, 390, 3, 24, 'mobile'));
  });

  it('keeps the DPR on touch devices and drops it on desktop', () => {
    expect(screenKey(390, 844, 3, 24, 'mobile')[2]).toBe(3);
    expect(screenKey(1920, 1080, 1, 24, 'desktop')[2]).toBeNull();
  });

  it('still separates different resolutions', () => {
    const keys = new Set(SCREENS.map(([w, h, s]) => JSON.stringify(screenKey(w / s, h / s, s, 24, 'desktop'))));
    // 1920x1080 appears twice with different OS scaling: same physical panel, same key.
    expect(keys.size).toBe(SCREENS.length - 2);
  });
});

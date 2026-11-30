/* eslint-disable @typescript-eslint/no-explicit-any */
import type { DeviceType, ScreenInfo } from './types';
import { hasWindow, mq, round } from './utils';

export function sizeClassOf(cssWidth: number): ScreenInfo['sizeClass'] {
  if (cssWidth < 480) return 'xs';
  if (cssWidth < 768) return 'sm';
  if (cssWidth < 1024) return 'md';
  if (cssWidth < 1440) return 'lg';
  if (cssWidth < 2200) return 'xl';
  return 'xxl';
}

/**
 * Estimate the physical screen diagonal. Browsers never expose real DPI, so this is a
 * heuristic and always carries a low-to-medium confidence:
 *  - phones/tablets: CSS pixels are specified as ~1/160 inch (Android dp) so inches ~ css / 160
 *  - desktops: no reliable ratio exists (92 ppi desktop monitor ... 220 ppi laptop); we use the
 *    DPR to pick a plausible ppi band: dpr 1 -> ~96 ppi, dpr 1.25-1.5 -> ~125, dpr >= 2 -> ~200.
 */
export function estimateDiagonal(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  type: DeviceType,
): ScreenInfo['estimatedDiagonalInches'] {
  if (!cssWidth || !cssHeight) return { value: null, confidence: 0, method: 'no screen size' };
  const diagCss = Math.hypot(cssWidth, cssHeight);
  if (type === 'mobile' || type === 'tablet' || type === 'wearable') {
    return { value: round(diagCss / 160, 1), confidence: 0.6, method: 'css px / 160 (device-independent pixel)' };
  }
  const ppi = dpr >= 1.9 ? 200 : dpr >= 1.2 ? 125 : 96;
  const diagPhysicalPx = diagCss * dpr;
  return {
    value: round(diagPhysicalPx / ppi, 1),
    confidence: type === 'tv' ? 0.15 : 0.25,
    method: `physical px / assumed ${ppi} ppi (from devicePixelRatio ${dpr})`,
  };
}

export function collectScreen(deviceType: DeviceType = 'unknown'): ScreenInfo {
  const hasW = hasWindow();
  const s: any = typeof screen !== 'undefined' ? screen : {};
  const w: any = hasW ? window : {};
  const dpr = w.devicePixelRatio || 1;
  const width = s.width || 0;
  const height = s.height || 0;

  const orient = s.orientation?.type as string | undefined;
  let orientation: ScreenInfo['orientation'] = 'unknown';
  if (orient) orientation = orient.startsWith('portrait') ? 'portrait' : 'landscape';
  else if (width && height) orientation = height >= width ? 'portrait' : 'landscape';

  // Desktop zoom: outerWidth is zoom-independent device-independent px, innerWidth shrinks when zooming in.
  let zoom: ScreenInfo['zoom'] = { value: null, method: 'unavailable' };
  if (hasW && w.outerWidth > 0 && w.innerWidth > 0 && deviceType === 'desktop') {
    zoom = { value: round(w.outerWidth / w.innerWidth, 2), method: 'outerWidth / innerWidth (approximate, includes browser chrome)' };
  }

  let colorGamut: ScreenInfo['colorGamut'] = null;
  if (mq('(color-gamut: rec2020)')) colorGamut = 'rec2020';
  else if (mq('(color-gamut: p3)')) colorGamut = 'p3';
  else if (mq('(color-gamut: srgb)')) colorGamut = 'srgb';

  return {
    width,
    height,
    availWidth: s.availWidth || 0,
    availHeight: s.availHeight || 0,
    physicalWidth: Math.round(width * dpr),
    physicalHeight: Math.round(height * dpr),
    devicePixelRatio: round(dpr, 3),
    colorDepth: s.colorDepth || 0,
    pixelDepth: s.pixelDepth || 0,
    orientation,
    orientationAngle: typeof s.orientation?.angle === 'number' ? s.orientation.angle : null,
    viewport: {
      innerWidth: w.innerWidth || 0,
      innerHeight: w.innerHeight || 0,
      outerWidth: w.outerWidth || 0,
      outerHeight: w.outerHeight || 0,
      visualScale: w.visualViewport?.scale ?? null,
    },
    zoom,
    isExtended: typeof s.isExtended === 'boolean' ? s.isExtended : null,
    colorGamut,
    hdr: mq('(dynamic-range: high)'),
    sizeClass: sizeClassOf(Math.min(width, height) ? Math.max(width, height) : 0),
    estimatedDiagonalInches: estimateDiagonal(width, height, dpr, deviceType),
  };
}

// Physical panel dimensions (either axis) of common desktop, laptop, tablet and phone screens.
const KNOWN_DIMS = [
  600, 640, 720, 750, 768, 800, 828, 864, 900, 960, 1024, 1050, 1080, 1125, 1152, 1170, 1179, 1200, 1242,
  1280, 1284, 1290, 1320, 1334, 1360, 1366, 1440, 1504, 1536, 1600, 1620, 1640, 1664, 1680, 1728, 1792,
  1800, 1824, 1920, 1964, 2000, 2048, 2160, 2224, 2234, 2256, 2340, 2388, 2400, 2436, 2496, 2532, 2556,
  2560, 2622, 2688, 2732, 2752, 2778, 2796, 2868, 2880, 2960, 3000, 3024, 3072, 3200, 3216, 3240, 3384,
  3440, 3456, 3840, 4096, 4320, 5120, 6016, 7680,
];

/**
 * Recover a physical pixel dimension from a CSS size that the browser rounded after dividing by the
 * zoomed DPR. The error is at most dpr/2 (rounding) or dpr (floor/ceil), so the value snaps to a known
 * panel dimension within that tolerance, and otherwise to a grid as coarse as the error.
 */
export function physicalDim(css: number, dpr: number): number {
  const d = dpr > 0 ? dpr : 1;
  const raw = css * d;
  const tol = d / 2 + 1;
  let best = 0;
  for (const k of KNOWN_DIMS) if (Math.abs(raw - k) <= tol && (!best || Math.abs(raw - k) < Math.abs(raw - best))) best = k;
  if (best) return best;
  const grid = Math.max(2, Math.ceil(d) * 2);
  return Math.round(raw / grid) * grid;
}

/**
 * Screen identity that survives browser zoom and rotation.
 *
 * Desktop browsers scale both `screen.width` (CSS px) and `devicePixelRatio` with the page zoom, so
 * neither may be hashed directly. Their product, the physical resolution, is zoom-invariant up to the
 * rounding of the CSS size, which `physicalDim` absorbs. On touch devices there is no browser zoom on
 * `screen`, so the DPR itself is a stable, distinguishing signal and is kept.
 */
export function screenKey(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  colorDepth: number,
  type: DeviceType,
): [number, number, number | null, number] {
  const a = physicalDim(cssWidth, dpr);
  const b = physicalDim(cssHeight, dpr);
  const touch = type === 'mobile' || type === 'tablet' || type === 'wearable';
  return [Math.min(a, b), Math.max(a, b), touch ? round(dpr || 1, 2) : null, colorDepth || 0];
}

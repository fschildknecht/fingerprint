/* eslint-disable @typescript-eslint/no-explicit-any */
import { withTimeout } from '@fingerprint/core';
import type { Collector } from './types';

const FONTS = [
  // Windows
  'Arial', 'Arial Black', 'Arial Narrow', 'Bahnschrift', 'Calibri', 'Cambria', 'Cambria Math', 'Candara', 'Comic Sans MS',
  'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Ebrima', 'Franklin Gothic Medium', 'Gabriola', 'Gadugi', 'Georgia',
  'Impact', 'Ink Free', 'Javanese Text', 'Leelawadee UI', 'Lucida Console', 'Lucida Sans Unicode', 'Malgun Gothic',
  'Microsoft Himalaya', 'Microsoft JhengHei', 'Microsoft New Tai Lue', 'Microsoft PhagsPa', 'Microsoft Sans Serif',
  'Microsoft Tai Le', 'Microsoft YaHei', 'Microsoft Yi Baiti', 'MingLiU-ExtB', 'Mongolian Baiti', 'MS Gothic', 'MV Boli',
  'Myanmar Text', 'Nirmala UI', 'Palatino Linotype', 'Segoe MDL2 Assets', 'Segoe Print', 'Segoe Script', 'Segoe UI',
  'Segoe UI Emoji', 'Segoe UI Historic', 'Segoe UI Symbol', 'SimSun', 'Sitka', 'Sylfaen', 'Symbol', 'Tahoma',
  'Times New Roman', 'Trebuchet MS', 'Verdana', 'Webdings', 'Wingdings', 'Yu Gothic',
  // macOS / iOS
  'American Typewriter', 'Andale Mono', 'Apple Chancery', 'Apple Color Emoji', 'Apple SD Gothic Neo', 'Avenir', 'Avenir Next',
  'Baskerville', 'Big Caslon', 'Brush Script MT', 'Chalkboard', 'Chalkduster', 'Cochin', 'Copperplate', 'Didot', 'Futura',
  'Geneva', 'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Hoefler Text', 'Lucida Grande', 'Marker Felt', 'Menlo', 'Monaco',
  'Optima', 'Palatino', 'Papyrus', 'PingFang SC', 'Rockwell', 'SF Pro Display', 'SF Mono', 'Skia', 'Snell Roundhand', 'Zapfino',
  // Linux / Android / ChromeOS
  'Cantarell', 'DejaVu Sans', 'DejaVu Sans Mono', 'DejaVu Serif', 'Droid Sans', 'Droid Serif', 'FreeMono', 'Liberation Mono',
  'Liberation Sans', 'Liberation Serif', 'Noto Color Emoji', 'Noto Sans', 'Noto Serif', 'Roboto', 'Ubuntu', 'Ubuntu Mono',
  'Open Sans', 'Lato', 'Source Sans Pro', 'Fira Code',
  // Office / Adobe / commonly installed
  'Garamond', 'Century Gothic', 'Bookman Old Style', 'Book Antiqua', 'Rockwell Extra Bold', 'Minion Pro', 'Myriad Pro',
  'Adobe Garamond Pro', 'Calisto MT', 'MS Reference Sans Serif',
];

const BASE = ['monospace', 'sans-serif', 'serif'];
const PROBE = 'mmMwWLliI0O&1lé中文';

/** Explicit CSS so nothing inherited from the host page (letter-spacing, text-transform, font-size-adjust...) leaks in. */
export const PROBE_CSS =
  'position:absolute;left:0;top:0;margin:0;padding:0;border:0;white-space:nowrap;font-style:normal;font-weight:400;' +
  'font-variant:normal;font-stretch:normal;line-height:normal;letter-spacing:normal;word-spacing:normal;text-transform:none;' +
  'text-indent:0;text-rendering:auto;font-kerning:auto;font-feature-settings:normal;font-variation-settings:normal;' +
  'font-size-adjust:none;text-size-adjust:none;-webkit-text-size-adjust:none;zoom:1;transform:none;';

export interface Probe {
  span: HTMLElement;
  /** True when measuring inside an isolated iframe document (no host @font-face rules apply). */
  isolated: boolean;
  dispose(): void;
}

/**
 * A hidden span for layout measurement. Prefers a detached same-origin iframe, whose document has
 * none of the host page's @font-face rules, so webfonts loading on the page cannot change results.
 * Falls back to an offscreen div in the host document. `dispose()` is idempotent.
 */
export function createProbe(css: string): Probe | null {
  if (typeof document === 'undefined' || !document.body) return null;
  const body = document.body;
  let iframe: HTMLIFrameElement | null = null;
  try {
    iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.cssText =
      'position:fixed;left:-99999px;top:-99999px;width:4000px;height:600px;border:0;visibility:hidden;pointer-events:none';
    body.appendChild(iframe);
    const d = iframe.contentDocument;
    if (d?.body) {
      const span = d.createElement('span');
      span.style.cssText = PROBE_CSS + css;
      d.body.appendChild(span);
      const frame = iframe;
      return { span, isolated: true, dispose: () => frame.remove() };
    }
  } catch {
    /* sandboxed or blocked: fall back */
  }
  iframe?.remove();

  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;contain:layout style;';
  const span = document.createElement('span');
  span.style.cssText = PROBE_CSS + css;
  holder.appendChild(span);
  body.appendChild(holder);
  return { span, isolated: false, dispose: () => holder.remove() };
}

/** Families declared by the host page's @font-face rules. In the non-isolated fallback they are ambiguous. */
export function hostWebfontFamilies(): Set<string> {
  const out = new Set<string>();
  try {
    (document as any).fonts?.forEach?.((f: any) => out.add(String(f.family).replace(/^["']|["']$/g, '').toLowerCase()));
  } catch {
    /* ignore */
  }
  return out;
}

export function detectFonts(measure: (family: string) => number[], candidates: readonly string[]): string[] {
  const base = BASE.map((b) => measure(b));
  return candidates.filter((font) =>
    BASE.some((b, i) => {
      const [w, h] = measure(`'${font}',${b}`);
      return w !== base[i][0] || h !== base[i][1];
    }),
  );
}

export function fontsFingerprint(v: any): unknown {
  if (!v || v.supported === false) return v ? { supported: false } : undefined;
  return { detected: [...(v.detected ?? [])].sort() };
}

export const fonts: Collector = {
  id: 'fonts',
  stable: true,
  bits: 8,
  timeoutMs: 4000,
  fingerprint: fontsFingerprint,
  run() {
    const probe = createProbe('font-size:72px;');
    if (!probe) return { supported: false };
    try {
      const { span } = probe;
      span.textContent = PROBE;
      const measure = (family: string) => {
        span.style.fontFamily = family;
        // Fractional box size: offsetWidth rounds to whole pixels and hides fonts with near-identical metrics.
        const r = span.getBoundingClientRect();
        return [r.width, r.height];
      };
      // Without the isolated document, fonts the host page loads as webfonts are not a statement about the machine.
      const skip = probe.isolated ? new Set<string>() : hostWebfontFamilies();
      const candidates = FONTS.filter((f) => !skip.has(f.toLowerCase()));
      const detected = detectFonts(measure, candidates);
      return { supported: true, tested: candidates.length, detected, count: detected.length, isolated: probe.isolated };
    } finally {
      probe.dispose();
    }
  },
};

/** Fonts that the user has locally installed beyond the OS defaults need the Local Font Access API. */
export const localFonts: Collector = {
  id: 'localFonts',
  stable: true,
  bits: 6,
  optIn: true, // prompts the user for the "local-fonts" permission
  timeoutMs: 30000,
  fingerprint: (v: any) =>
    v?.supported && Array.isArray(v.families) ? { families: [...v.families].sort() } : v ? { supported: false } : undefined,
  async run() {
    const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
    if (!q) return { supported: false };
    try {
      // The permission prompt may stay open for a long time; bound by the wall clock.
      const list = await withTimeout(q.call(window), 25000);
      const families = [...new Set(list.map((f) => f.family))].sort();
      return { supported: true, count: families.length, families };
    } catch (e: any) {
      // Permission denied, blocked by Permissions-Policy, or timeout: reported as unsupported, never thrown.
      return { supported: false, error: String(e?.name ?? e?.message ?? e) };
    }
  },
};

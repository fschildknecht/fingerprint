/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canvasFingerprint } from '../packages/advanced/src/collectors/canvas';
import { webglFingerprint, webgl } from '../packages/advanced/src/collectors/webgl';
import { audioFingerprint, quantize, audio } from '../packages/advanced/src/collectors/audio';
import { detectFonts, fontsFingerprint, fonts } from '../packages/advanced/src/collectors/fonts';
import { emojiFingerprint } from '../packages/advanced/src/collectors/emoji';

afterEach(() => vi.unstubAllGlobals());

describe('canvasFingerprint', () => {
  const v = { supported: true, hash: 'h', geometryHash: 'g', blank: false, randomized: false };
  it('keeps the stable hashes', () => {
    expect(canvasFingerprint(v)).toEqual({ supported: true, hash: 'h', geometryHash: 'g', blank: false });
  });
  it('replaces noisy hashes by a stable marker', () => {
    const a = canvasFingerprint({ ...v, hash: 'x1', randomized: true });
    const b = canvasFingerprint({ ...v, hash: 'x2', randomized: true });
    expect(a).toEqual({ supported: true, randomized: true });
    expect(a).toEqual(b);
  });
  it('handles unsupported and missing values', () => {
    expect(canvasFingerprint({ supported: false })).toEqual({ supported: false });
    expect(canvasFingerprint(undefined)).toBeUndefined();
  });
});

describe('webglFingerprint', () => {
  const v = {
    supported: true, webgl1: true, webgl2: true, params: { A: 1 }, unmaskedVendor: 'V', unmaskedRenderer: 'R',
    precision: {}, extensions: ['b', 'a'], webgl2Extensions: ['d', 'c'], maxAnisotropy: 16, renderHash: 'rh',
    antialias: true, paramsHash: 'p', webgl2Hash: 'q', renderRandomized: false,
  };
  it('sorts extensions and drops volatile fields', () => {
    const f: any = webglFingerprint(v);
    expect(f.extensions).toEqual(['a', 'b']);
    expect(f.webgl2Extensions).toEqual(['c', 'd']);
    expect(f).not.toHaveProperty('antialias');
    expect(f).not.toHaveProperty('paramsHash');
  });
  it('is order independent', () => {
    expect(webglFingerprint({ ...v, extensions: ['a', 'b'] })).toEqual(webglFingerprint(v));
  });
  it('marks noisy render hashes', () => {
    expect((webglFingerprint({ ...v, renderHash: 'zz', renderRandomized: true }) as any).renderHash).toBe('randomized');
  });
});

describe('webgl collector', () => {
  it('releases every context and shares concurrent runs', async () => {
    const lose = vi.fn();
    let created = 0;
    const makeGl = () => {
      created++;
      return new Proxy({}, {
        get: (_t, p) => {
          if (p === 'getExtension') return (n: string) => (n === 'WEBGL_lose_context' ? { loseContext: lose } : null);
          if (p === 'getSupportedExtensions') return () => ['z', 'a'];
          if (p === 'getContextAttributes') return () => ({ antialias: true });
          if (p === 'getParameter') return () => 1;
          if (p === 'getShaderPrecisionFormat') return () => ({ rangeMin: 1, rangeMax: 1, precision: 1 });
          return typeof p === 'string' && /^[A-Z_0-9]+$/.test(p) ? 1 : () => ({});
        },
      });
    };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => makeGl() }) });
    const [a, b] = await Promise.all([webgl.run(), webgl.run()]);
    expect(a).toBe(b);
    expect(created).toBe(2);
    expect(lose).toHaveBeenCalledTimes(2);
    expect((webgl.fingerprint!(a) as any).extensions).toEqual(['a', 'z']);
  });
  it('reports unsupported when getContext throws', async () => {
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => {
          throw new Error('blocked');
        },
      }),
    });
    expect(await webgl.run()).toEqual({ supported: false });
  });
});

describe('audio', () => {
  it('quantize absorbs sub-1e-5 noise but separates larger differences', () => {
    expect(quantize(0.1234501)).toBe(quantize(0.1234502));
    expect(quantize(0.12345)).not.toBe(quantize(0.12355));
  });
  it('projection drops noisy values and the unrounded hash', () => {
    const v = { supported: true, sumRounded: 1.5, stableHash: 's', hash: 'raw', sampleRate: 44100, randomized: false };
    expect(audioFingerprint(v)).toEqual({ supported: true, sum: 1.5, hash: 's', sampleRate: 44100 });
    expect(audioFingerprint({ ...v, randomized: true, sumRounded: 9 })).toEqual({ supported: true, randomized: true, sampleRate: 44100 });
  });
  it('supports a callback-only startRendering and a stable result', async () => {
    class Fake {
      sampleRate = 44100;
      currentTime = 0;
      destination = {};
      oncomplete: any = null;
      createOscillator() {
        return { frequency: {}, connect() {}, start() {}, disconnect() {} };
      }
      createDynamicsCompressor() {
        return { reduction: -3, connect() {}, disconnect() {} };
      }
      startRendering() {
        const d = new Float32Array(5000).fill(0.001);
        setTimeout(() => this.oncomplete?.({ renderedBuffer: { getChannelData: () => d } }), 0);
        return undefined;
      }
    }
    vi.stubGlobal('window', { webkitOfflineAudioContext: Fake });
    const r: any = await audio.run();
    expect(r.supported).toBe(true);
    expect(r.randomized).toBe(false);
    expect(r.sumRounded).toBe(quantize(0.5));
  });
  it('detects noise between two renders', async () => {
    let n = 0;
    class Fake {
      sampleRate = 44100;
      currentTime = 0;
      destination = {};
      createOscillator() {
        return { frequency: {}, connect() {}, start() {}, disconnect() {} };
      }
      createDynamicsCompressor() {
        return { connect() {}, disconnect() {} };
      }
      async startRendering() {
        const d = new Float32Array(5000).fill(0.001 * ++n);
        return { getChannelData: () => d };
      }
    }
    vi.stubGlobal('window', { OfflineAudioContext: Fake });
    expect(((await audio.run()) as any).randomized).toBe(true);
  });
});

describe('fonts', () => {
  it('detectFonts compares against every generic base', () => {
    const measure = (fam: string) => (fam.startsWith("'Real'") ? [10, 5] : [20, 5]);
    expect(detectFonts(measure, ['Real', 'Missing'])).toEqual(['Real']);
  });
  it('projection sorts and ignores counters', () => {
    expect(fontsFingerprint({ supported: true, detected: ['b', 'a'], count: 2, tested: 9, isolated: true })).toEqual({ detected: ['a', 'b'] });
  });
  it('removes its DOM nodes even when measuring throws', () => {
    const removed = vi.fn();
    const mk = (): any => ({
      style: {},
      appendChild() {},
      remove: removed,
      setAttribute() {},
      getBoundingClientRect: () => {
        throw new Error('boom');
      },
    });
    const iframe: any = { ...mk(), contentDocument: { body: { appendChild() {} }, createElement: mk } };
    vi.stubGlobal('document', { body: { appendChild() {} }, createElement: () => iframe });
    expect(() => fonts.run()).toThrow('boom');
    expect(removed).toHaveBeenCalled();
  });
  it('reports unsupported without a body', () => {
    vi.stubGlobal('document', {});
    expect(fonts.run()).toEqual({ supported: false });
  });
});

describe('emojiFingerprint', () => {
  const base = { supported: true, newestUnicode: '15.0', tofu: [32, 75], metrics: { '6.0': [64, 75], '15.0': [64.0004, 75] }, flag: [64, 75], keycap: [32, 75] };
  it('is invariant to uniform scaling (zoom) and keeps ratios', () => {
    const z = { ...base, tofu: [64, 150], metrics: { '6.0': [128, 150], '15.0': [128.0008, 150] }, flag: [128, 150], keycap: [64, 150] };
    expect(emojiFingerprint(z)).toEqual(emojiFingerprint(base));
    expect((emojiFingerprint(base) as any).newest).toBe('15.0');
  });
});

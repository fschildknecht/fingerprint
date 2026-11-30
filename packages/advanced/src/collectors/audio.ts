/* eslint-disable @typescript-eslint/no-explicit-any */
import { sha256, withTimeout } from '@fingerprint/core';
import type { Collector } from './types';

/** Samples are quantised to 1e-5: identical across runs on one machine, still differs across audio stacks. */
const QUANT = 1e5;

export const quantize = (x: number): number => Math.round(x * QUANT) / QUANT;

export function audioFingerprint(v: any): unknown {
  if (!v || v.supported === false) return v ? { supported: false } : undefined;
  if (v.randomized) return { supported: true, randomized: true, sampleRate: v.sampleRate ?? null };
  return { supported: true, sum: v.sumRounded, hash: v.stableHash, sampleRate: v.sampleRate ?? null };
}

async function renderOnce(Ctx: any, ms: number): Promise<{ data: Float32Array; sampleRate: number; reduction: number | null }> {
  const ctx = new Ctx(1, 5000, 44100);
  let osc: any;
  let comp: any;
  try {
    osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 10000;
    comp = ctx.createDynamicsCompressor();
    const set = (p: string, v: number) => {
      if (comp[p]?.setValueAtTime) comp[p].setValueAtTime(v, ctx.currentTime);
    };
    set('threshold', -50);
    set('knee', 40);
    set('ratio', 12);
    set('attack', 0);
    set('release', 0.25);
    osc.connect(comp);
    comp.connect(ctx.destination);
    osc.start(0);

    // Old WebKit only supports the oncomplete callback and startRendering() returns undefined.
    const rendered = new Promise<AudioBuffer>((resolve, reject) => {
      ctx.oncomplete = (e: any) => resolve(e.renderedBuffer);
      let p: any;
      try {
        p = ctx.startRendering();
      } catch (e) {
        reject(e);
        return;
      }
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    });
    const buffer = await withTimeout(rendered, ms);
    return {
      data: buffer.getChannelData(0).slice(4500),
      sampleRate: ctx.sampleRate,
      reduction: typeof comp.reduction === 'number' ? comp.reduction : comp.reduction?.value ?? null,
    };
  } finally {
    try {
      osc?.disconnect();
      comp?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      ctx.oncomplete = null;
      ctx.close?.()?.catch?.(() => {});
    } catch {
      /* OfflineAudioContext.close is missing or throws in some engines */
    }
  }
}

const sumAbs = (d: Float32Array) => {
  let s = 0;
  for (let i = 0; i < d.length; i++) s += Math.abs(d[i]);
  return s;
};

let inflight: Promise<unknown> | null = null;

async function collect(): Promise<unknown> {
  const Ctx = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (!Ctx) return { supported: false };
  const a = await renderOnce(Ctx, 2000);
  // A second render only detects noise (Brave farbling, extensions); its failure is not fatal.
  let randomized = false;
  try {
    const b = await renderOnce(Ctx, 1000);
    randomized = sumAbs(a.data) !== sumAbs(b.data);
  } catch {
    /* no verdict */
  }
  const sum = sumAbs(a.data);
  return {
    supported: true,
    sum,
    sumRounded: quantize(sum),
    hash: await sha256(Array.from(a.data).join(',')),
    stableHash: await sha256(Array.from(a.data, quantize).join(',')),
    randomized,
    sampleRate: a.sampleRate,
    compressorReduction: a.reduction,
  };
}

export const audio: Collector = {
  id: 'audio',
  stable: true,
  bits: 5,
  timeoutMs: 4000,
  fingerprint: audioFingerprint,
  run() {
    inflight ??= collect().finally(() => {
      inflight = null;
    });
    return inflight;
  },
};

export const audioContext: Collector = {
  id: 'audioContext',
  stable: true,
  slow: true,
  bits: 2,
  async run() {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return { supported: false };
    let ctx: any;
    try {
      ctx = new Ctx();
      return {
        supported: true,
        sampleRate: ctx.sampleRate,
        baseLatency: ctx.baseLatency ?? null,
        outputLatency: ctx.outputLatency ?? null,
        maxChannelCount: ctx.destination.maxChannelCount,
        state: ctx.state,
      };
    } finally {
      try {
        ctx?.close?.()?.catch?.(() => {});
      } catch {
        /* ignore */
      }
    }
  },
};

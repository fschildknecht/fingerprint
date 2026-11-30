/* eslint-disable @typescript-eslint/no-explicit-any */
import { nav, round, withTimeout } from '@fingerprint/core';
import type { Collector } from './types';
import { attempt } from './system';

export type GpuClass = 'software' | 'integrated' | 'discrete' | 'mobile' | 'unknown';

/** Classify a GPU from its (unmasked) WebGL renderer string. Heuristic, vendors rename things. */
export function gpuClass(renderer: string | null | undefined): GpuClass {
  const r = (renderer ?? '').toLowerCase();
  if (!r) return 'unknown';
  if (/swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render|software/.test(r)) return 'software';
  if (/adreno|mali|powervr|videocore|immortalis|xclipse/.test(r)) return 'mobile';
  if (/apple (m\d|gpu)/.test(r)) return /apple gpu/.test(r) ? 'mobile' : 'integrated';
  if (/geforce|rtx|gtx|quadro|tesla|nvidia|radeon rx|radeon pro|arc a\d|arc\(tm\) a\d/.test(r)) return 'discrete';
  if (/intel|uhd|iris|radeon\(tm\) graphics|radeon graphics|vega|amd radeon\(tm\)/.test(r)) return 'integrated';
  return 'unknown';
}

const COMMON_HZ = [24, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 170, 180, 240, 360];

/** Median frame interval over ~10 rAF callbacks, snapped to the nearest common refresh rate. */
function measureRefreshRate(): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function' || document.visibilityState === 'hidden') return resolve(null);
    const deltas: number[] = [];
    let last = 0;
    let finished = false;
    const timer = setTimeout(() => {
      finished = true;
      resolve(null);
    }, 2000);
    const tick = (t: number) => {
      if (finished) return; // timed out: stop scheduling frames
      if (last) deltas.push(t - last);
      last = t;
      if (deltas.length < 14) return requestAnimationFrame(tick);
      finished = true;
      clearTimeout(timer);
      const sorted = deltas.slice(4).sort((a, b) => a - b); // drop warm-up frames
      const hz = 1000 / sorted[Math.floor(sorted.length / 2)];
      resolve(COMMON_HZ.reduce((best, c) => (Math.abs(c - hz) < Math.abs(best - hz) ? c : best)));
    };
    try {
      requestAnimationFrame(tick);
    } catch {
      finished = true;
      clearTimeout(timer);
      resolve(null);
    }
  });
}

async function webgpuInfo(): Promise<unknown> {
  const gpu = nav().gpu;
  if (!gpu?.requestAdapter) return null;
  // The first request can come back empty while the GPU process starts; ask once more before giving up.
  let adapter = await withTimeout<any>(Promise.resolve(gpu.requestAdapter()), 2500).catch(() => null);
  if (!adapter) adapter = await withTimeout<any>(Promise.resolve(gpu.requestAdapter()), 2000).catch(() => null);
  if (!adapter) return { supported: true, adapter: null };
  let info: any = adapter.info;
  if (!info) info = await withTimeout<any>(Promise.resolve(adapter.requestAdapterInfo?.()), 1000).catch(() => null);
  info = info ?? {};
  const L = adapter.limits ?? {};
  return {
    supported: true,
    vendor: info.vendor || null,
    architecture: info.architecture || null,
    device: info.device || null,
    description: info.description || null,
    isFallbackAdapter: adapter.isFallbackAdapter ?? null,
    features: attempt(() => [...(adapter.features ?? [])].sort(), [] as string[]),
    limits: {
      maxTextureDimension2D: L.maxTextureDimension2D,
      maxBufferSize: L.maxBufferSize,
      maxStorageBufferBindingSize: L.maxStorageBufferBindingSize,
      maxComputeWorkgroupStorageSize: L.maxComputeWorkgroupStorageSize,
      maxComputeInvocationsPerWorkgroup: L.maxComputeInvocationsPerWorkgroup,
    },
  };
}

export const hardware: Collector = {
  id: 'hardware',
  stable: true,
  bits: 5,
  timeoutMs: 6000, // first WebGPU adapter request can compile shaders
  // No adapter (absent API, failed request or null) contributes nothing instead of a value that differs
  // between loads. Adapter strings other than vendor/architecture are often empty or quantised.
  fingerprint: (v) => {
    const g = v?.webgpu;
    if (!g || !g.supported || g.adapter === null) return undefined;
    return { vendor: g.vendor, architecture: g.architecture, isFallbackAdapter: g.isFallbackAdapter, features: g.features, limits: g.limits };
  },
  async run() {
    return { webgpu: await webgpuInfo().catch(() => null) };
  },
};

/** Not part of the visitorId: it changes with power saving, external monitors and window position. Runs alone, because frames starve while the page is busy. */
export const refreshRate: Collector = {
  id: 'refreshRate',
  stable: false,
  exclusive: true,
  bits: 2,
  timeoutMs: 3000,
  async run() {
    const hz = await measureRefreshRate();
    return { hz: hz === null ? null : round(hz, 0) };
  },
};

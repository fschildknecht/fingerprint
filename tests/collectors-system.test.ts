import { describe, expect, it } from 'vitest';
import { navigatorInfo, timezone, css, engine } from '../packages/advanced/src/collectors/system';
import { plugins, browserSpecs } from '../packages/advanced/src/collectors/specs';
import { hardware } from '../packages/advanced/src/collectors/hardware';
import { keyboard, availability } from '../packages/advanced/src/collectors/input';
import { sensors } from '../packages/advanced/src/collectors/device';
import { speechVoices } from '../packages/advanced/src/collectors/media';
import { mediaCapabilities } from '../packages/advanced/src/collectors/capabilities';

const fp = (c: { fingerprint?: (v: any) => unknown }, v: any) => JSON.stringify(c.fingerprint ? c.fingerprint(v) : v);

describe('collector fingerprint projections', () => {
  it('navigator ignores heap limit, window key count and plugin order', () => {
    const a = { userAgent: 'x', plugins: ['A', 'B'], mimeTypes: ['p', 'q'], jsHeapSizeLimit: 1, windowKeys: 900 };
    const b = { userAgent: 'x', plugins: ['B', 'A'], mimeTypes: ['q', 'p'], jsHeapSizeLimit: 2, windowKeys: 950 };
    expect(fp(navigatorInfo, a)).toBe(fp(navigatorInfo, b));
    expect(fp(navigatorInfo, a)).not.toBe(fp(navigatorInfo, { ...a, userAgent: 'y' }));
  });

  it('timezone ignores the current (DST dependent) offset', () => {
    const a = { timeZone: 'Europe/Zurich', offsetNow: -60, historicOffsets: [1, 2] };
    expect(fp(timezone, a)).toBe(fp(timezone, { ...a, offsetNow: -120 }));
    expect(fp(timezone, a)).not.toBe(fp(timezone, { ...a, timeZone: 'UTC' }));
  });

  it('css ignores zoom, color scheme, orientation and display mode', () => {
    const base = (scheme: string[], dppx: number) => ({
      mediaFeatures: { 'prefers-color-scheme': scheme, orientation: ['landscape'], 'display-mode': ['browser'], pointer: ['fine'] },
      systemColors: { Canvas: 'rgb(255, 255, 255)' },
      resolutionDppx: dppx,
    });
    expect(fp(css, base(['light'], 1))).toBe(fp(css, base(['dark'], 1.5)));
    const other = base(['light'], 1);
    other.mediaFeatures.pointer = ['coarse'];
    expect(fp(css, other)).not.toBe(fp(css, base(['light'], 1)));
  });

  it('engine ignores timer precision', () => {
    expect(fp(engine, { errorMessage: 'm', timePrecisionMs: 0.1 })).toBe(fp(engine, { errorMessage: 'm', timePrecisionMs: 0.2 }));
  });

  it('plugins are order independent', () => {
    const p = (order: number[]) => ({ count: 2, plugins: order.map((i) => ({ name: `P${i}`, mimeTypes: i ? ['b', 'a'] : ['a', 'b'] })) });
    expect(fp(plugins, p([0, 1]))).toBe(fp(plugins, p([1, 0])));
  });

  it('browserSpecs ignores permission, network, protocol and webauthn availability', () => {
    const v = (over: any) => ({
      webauthn: { supported: true, platformAuthenticator: true, conditionalMediation: null, clientCapabilities: true, ...over.webauthn },
      context: { secureContext: true, httpProtocol: 'h2', notificationPermission: 'default', online: true, standalonePwa: false, ...over.context },
    });
    const a = v({});
    const b = v({ webauthn: { platformAuthenticator: null, conditionalMediation: true }, context: { httpProtocol: 'h3', notificationPermission: 'granted', online: false, standalonePwa: true } });
    expect(fp(browserSpecs, a)).toBe(fp(browserSpecs, b));
    expect(fp(browserSpecs, a)).not.toBe(fp(browserSpecs, v({ context: { secureContext: false } })));
  });

  it('hardware contributes nothing without a WebGPU adapter and ignores free-text adapter info', () => {
    expect(hardware.fingerprint!({ webgpu: null })).toBeUndefined();
    expect(hardware.fingerprint!({ webgpu: { supported: true, adapter: null } })).toBeUndefined();
    const g = (device: string) => ({ webgpu: { supported: true, vendor: 'nvidia', architecture: 'ada', device, description: device, features: ['a'], limits: {} } });
    expect(fp(hardware, g(''))).toBe(fp(hardware, g('rtx 4080')));
  });

  it('keyboard contributes nothing when blocked or empty', () => {
    expect(keyboard.fingerprint!({ supported: false, blocked: true })).toBeUndefined();
    expect(keyboard.fingerprint!({ supported: true, size: 0, family: null, layout: '' })).toBeUndefined();
    expect(keyboard.fingerprint!({ supported: true, size: 48, family: 'QWERTZ', layout: 'KeyQ=q' })).toEqual({ family: 'QWERTZ', layout: 'KeyQ=q' });
  });

  it('availability keeps only pointer capabilities', () => {
    const a = { bluetoothAdapter: true, xr: { vr: null }, multiScreen: false, pointer: { fine: true, coarse: false } };
    expect(fp(availability, a)).toBe(fp(availability, { ...a, bluetoothAdapter: null, multiScreen: true, xr: { vr: true } }));
  });

  it('sensors ignore connected gamepads', () => {
    const s = (g: number) => ({ deviceMotion: true, peripherals: { usb: true, gamepads: g } });
    expect(fp(sensors, s(0))).toBe(fp(sensors, s(2)));
  });

  it('speechVoices: order and default flag do not matter, an empty list contributes nothing', () => {
    const v1 = { supported: true, voices: [{ name: 'B', lang: 'de', default: true }, { name: 'A', lang: 'en', default: false }] };
    const v2 = { supported: true, voices: [{ name: 'A', lang: 'en', default: true }, { name: 'B', lang: 'de', default: false }] };
    expect(fp(speechVoices, v1)).toBe(fp(speechVoices, v2));
    expect(speechVoices.fingerprint!({ supported: true, count: 0, voices: [] })).toBeUndefined();
    expect(speechVoices.fingerprint!({ supported: false })).toBeUndefined();
  });

  it('mediaCapabilities normalises smooth/efficient flags and drops timed-out probes', () => {
    const v = (h264: string | null) => ({ supported: true, decode: { h264, av1: '-' }, webCodecs: null, hardwareDecode: [], hdrPlayback: [] });
    expect(fp(mediaCapabilities, v('hs'))).toBe(fp(mediaCapabilities, v('h')));
    expect(fp(mediaCapabilities, v('s'))).toBe(fp(mediaCapabilities, v('y')));
    expect(fp(mediaCapabilities, v('h'))).not.toBe(fp(mediaCapabilities, v('s')));
    expect(mediaCapabilities.fingerprint!({ supported: false })).toBeUndefined();
  });
});

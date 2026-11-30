/* eslint-disable @typescript-eslint/no-explicit-any */
import { mq, nav, withTimeout } from '@fingerprint/core';
import type { Collector } from './types';
import { attempt } from './system';

/** Keys whose character differs between layouts, so a handful identifies QWERTY/QWERTZ/AZERTY/Dvorak/... */
const KEYS = ['KeyQ', 'KeyW', 'KeyY', 'KeyZ', 'KeyA', 'KeyM', 'Semicolon', 'Comma', 'Period', 'Slash', 'Minus', 'Equal', 'BracketLeft', 'Backquote', 'IntlBackslash', 'IntlYen'];

/**
 * Physical keyboard layout (Chromium, secure context). Tells layout and often the user's country
 * regardless of the language setting, e.g. a Swiss-German layout behind an English browser.
 */
export const keyboard: Collector = {
  id: 'keyboard',
  // Follows the active OS input language, which multilingual users switch all the time (de-CH/fr-CH,
  // en/ru...). Reported, but not part of visitorId.
  stable: false,
  bits: 3,
  timeoutMs: 1500,
  // getLayoutMap rejects in cross-origin frames or without the keyboard-map policy, and can be empty before the
  // layout is known. Those runs contribute nothing rather than a value that differs from a successful load.
  fingerprint: (v) => (v?.supported && v.size > 0 ? { family: v.family, layout: v.layout } : undefined),
  async run() {
    const kb = nav().keyboard;
    if (!kb?.getLayoutMap) return { supported: false };
    let map: Map<string, string>;
    try {
      map = await withTimeout<Map<string, string>>(Promise.resolve(kb.getLayoutMap()), 1200);
    } catch {
      return { supported: false, blocked: true };
    }
    const layout = KEYS.map((k) => `${k}=${map.get(k) ?? ''}`).join(',');
    const q = map.get('KeyQ'), w = map.get('KeyW'), y = map.get('KeyY'), z = map.get('KeyZ'), a = map.get('KeyA');
    let family: string | null = null;
    if (q === 'q' && w === 'w') family = y === 'z' && z === 'y' ? 'QWERTZ' : 'QWERTY';
    else if (q === 'a' && w === 'z') family = 'AZERTY';
    else if (q === "'" || a === 'a' && map.get('Semicolon') === 's') family = 'Dvorak-like';
    return { supported: true, size: map.size, family, layout };
  },
};

/**
 * Hardware that exists on this device, asked without any permission prompt. Adapters being
 * present or absent separates laptops, desktops, VMs and phones, and anti-detect profiles rarely
 * emulate these.
 */
export const availability: Collector = {
  id: 'availability',
  stable: true,
  bits: 3,
  timeoutMs: 2500,
  // Bluetooth/XR depend on a radio toggle or a running headset runtime, multiScreen on attached monitors,
  // and all of them time out to null. Only the pointer capabilities are kept.
  fingerprint: (v) => ({ pointer: v?.pointer }),
  async run() {
    const n = nav();
    const ask = async <T>(f: () => Promise<T> | undefined): Promise<T | null> => {
      try {
        const p = f();
        return p ? await withTimeout<T>(p, 1500) : null;
      } catch {
        return null;
      }
    };
    const [bluetooth, vr, ar] = await Promise.all([
      ask<boolean>(() => n.bluetooth?.getAvailability?.()),
      ask<boolean>(() => n.xr?.isSessionSupported?.('immersive-vr')),
      ask<boolean>(() => n.xr?.isSessionSupported?.('immersive-ar')),
    ]);
    return {
      bluetoothAdapter: bluetooth,
      xr: { vr, ar },
      multiScreen: attempt(() => (window.screen as any).isExtended ?? null, null),
      pointer: { fine: mq('(any-pointer: fine)'), coarse: mq('(any-pointer: coarse)') },
    };
  },
};

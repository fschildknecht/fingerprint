/* eslint-disable @typescript-eslint/no-explicit-any */
import { nav, round, withTimeout } from '@fingerprint/core';
import type { Collector } from './types';
import { omit } from './system';

export const sensors: Collector = {
  id: 'sensors',
  stable: true,
  bits: 4,
  // Connected gamepads come and go.
  fingerprint: (v) => ({ ...v, peripherals: omit(v?.peripherals, ['gamepads']) }),
  run() {
    const w = window as any;
    const n = nav();
    const has = (k: string) => {
      try {
        return k in w;
      } catch {
        return false;
      }
    };
    const touchEvent = (() => {
      try {
        document.createEvent('TouchEvent');
        return true;
      } catch {
        return false;
      }
    })();
    return {
      deviceMotion: has('DeviceMotionEvent'),
      deviceOrientation: has('DeviceOrientationEvent'),
      // iOS 13+ gates motion events behind an explicit permission call
      motionNeedsPermission: typeof w.DeviceMotionEvent?.requestPermission === 'function',
      genericSensors: ['Accelerometer', 'Gyroscope', 'Magnetometer', 'AbsoluteOrientationSensor', 'RelativeOrientationSensor', 'LinearAccelerationSensor', 'GravitySensor', 'AmbientLightSensor'].filter(has),
      touch: { maxTouchPoints: n.maxTouchPoints ?? 0, touchEvent, ontouchstart: 'ontouchstart' in w, pointerEvents: has('PointerEvent') },
      peripherals: {
        vibrate: typeof n.vibrate === 'function',
        bluetooth: !!n.bluetooth,
        usb: !!n.usb,
        hid: !!n.hid,
        serial: !!n.serial,
        nfc: has('NDEFReader'),
        xr: !!n.xr,
        gpu: !!n.gpu,
        wakeLock: !!n.wakeLock,
        share: typeof n.share === 'function',
        contacts: !!n.contacts,
        geolocation: !!n.geolocation,
        gamepads: (() => {
          try {
            return typeof n.getGamepads === 'function' ? Array.from(n.getGamepads() as ArrayLike<unknown>).filter(Boolean).length : null;
          } catch {
            return null; // permissions policy "gamepad" or insecure context
          }
        })(),
      },
    };
  },
};

export const battery: Collector = {
  id: 'battery',
  stable: false,
  bits: 1,
  timeoutMs: 1500,
  async run() {
    const n = nav();
    if (typeof n.getBattery !== 'function') return { supported: false };
    const b = await withTimeout<any>(Promise.resolve(n.getBattery()), 1200);
    return {
      supported: true,
      charging: b.charging,
      level: round(b.level, 2),
      chargingTime: Number.isFinite(b.chargingTime) ? b.chargingTime : null,
      dischargingTime: Number.isFinite(b.dischargingTime) ? b.dischargingTime : null,
    };
  },
};

const PERMISSIONS = [
  'geolocation', 'notifications', 'push', 'midi', 'camera', 'microphone', 'speaker-selection', 'background-sync',
  'bluetooth', 'persistent-storage', 'ambient-light-sensor', 'accelerometer', 'gyroscope', 'magnetometer',
  'clipboard-read', 'clipboard-write', 'display-capture', 'nfc', 'screen-wake-lock', 'storage-access',
  'window-management', 'local-fonts', 'idle-detection', 'payment-handler', 'top-level-storage-access',
];

/** Queries only. Never requests a permission, so no prompt is shown. */
export const permissions: Collector = {
  id: 'permissions',
  stable: false,
  bits: 2,
  timeoutMs: 2500,
  async run() {
    const p = nav().permissions;
    if (!p?.query) return { supported: false };
    const entries = await Promise.all(
      PERMISSIONS.map(async (name) => {
        try {
          return [name, (await withTimeout<any>(Promise.resolve(p.query({ name })), 1500)).state] as const;
        } catch {
          return [name, 'unsupported'] as const;
        }
      }),
    );
    return { supported: true, states: Object.fromEntries(entries) };
  },
};

export const storage: Collector = {
  id: 'storage',
  stable: false,
  bits: 2,
  timeoutMs: 2500,
  async run() {
    const w = window as any;
    const n = nav();
    const attempt = <T>(f: () => T): T | null => {
      try {
        return f();
      } catch {
        return null;
      }
    };
    const est = n.storage?.estimate ? await withTimeout<any>(Promise.resolve(n.storage.estimate()), 1500).catch(() => null) : null;
    const persisted = n.storage?.persisted ? await withTimeout<any>(Promise.resolve(n.storage.persisted()), 1500).catch(() => null) : null;

    const idb = await new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), 1500); // some browsers never fire either event (e.g. blocked storage)
      try {
        const req = indexedDB.open('__fp_probe__');
        req.onsuccess = () => {
          req.result.close();
          indexedDB.deleteDatabase('__fp_probe__');
          resolve(true);
        };
        req.onerror = () => resolve(false);
        req.onblocked = () => resolve(false);
      } catch {
        resolve(false);
      }
    });

    const quota = est?.quota ?? null;
    return {
      quota,
      usage: est?.usage ?? null,
      persisted,
      localStorage: attempt(() => !!w.localStorage),
      sessionStorage: attempt(() => !!w.sessionStorage),
      indexedDB: idb,
      cacheStorage: 'caches' in w,
      serviceWorker: 'serviceWorker' in n,
      cookies: n.cookieEnabled ?? null,
      // Private-window detection lives in the dedicated privateMode collector.
    };
  },
};

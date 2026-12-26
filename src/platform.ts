import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { KeepAwake } from '@capacitor-community/keep-awake';
/** The few things that differ between the Android app, the iPhone app and a browser. */
export const native = Capacitor.isNativePlatform();
const quiet = (p: Promise<unknown>) => void p.catch(() => {});
export const buzz = {
  shot() { native ? quiet(Haptics.impact({ style: ImpactStyle.Light })) : navigator.vibrate?.(12); },
  hurt() { native ? quiet(Haptics.impact({ style: ImpactStyle.Heavy })) : navigator.vibrate?.(60); },
  out() { native ? quiet(Haptics.notification({ type: NotificationType.Error })) : navigator.vibrate?.([80, 50, 160]); },
  kill() { native ? quiet(Haptics.notification({ type: NotificationType.Success })) : navigator.vibrate?.([30, 40, 30]); },
};
let lock: { release(): Promise<void> } | null = null, want = false;
export async function awake(on: boolean) {
  want = on; if (native) return quiet(on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
  try { if (on && !lock) lock = await (navigator as never as { wakeLock?: { request(t: string): Promise<typeof lock> } }).wakeLock?.request('screen') ?? null; else if (!on) { await lock?.release(); lock = null; } } catch { lock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && want && !native) { lock = null; void awake(true); } });
/** Browser only: go full screen and sideways where the phone lets a page do that (Android). */
export async function immersive() { if (native || !matchMedia('(pointer: coarse)').matches) return; try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await (screen.orientation as never as { lock?(o: string): Promise<void> }).lock?.('landscape'); } catch { /* iPhone Safari: the player turns the phone */ } }
export function motion(cb: (yaw: number, pitch: number, jolt: number) => void) {
  const D = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined; if (!D) return;
  const go = () => addEventListener('devicemotion', e => { const r = e.rotationRate, a = e.acceleration; if (!r) return; const o = (screen.orientation?.angle ?? (window as never as { orientation?: number }).orientation ?? 0) as number; const j = a ? Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) : 0, x = r.beta ?? 0, y = r.gamma ?? 0; o === 90 ? cb(-x, y, j) : o === 270 || o === -90 ? cb(x, -y, j) : cb(y, x, j); });
  D.requestPermission ? D.requestPermission().then(s => { if (s === 'granted') go(); }).catch(() => {}) : go();
}
export const store = { get(k: string) { try { return localStorage.getItem('roomfire.' + k); } catch { return null; } }, set(k: string, v: string) { try { localStorage.setItem('roomfire.' + k, v); } catch { /* private mode */ } } };
/** Identifies this phone to a host so a dropped player gets their score back. Lives for one tab. */
export const token = (() => { const make = () => Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join(''); try { const s = sessionStorage.getItem('roomfire.token') ?? make(); sessionStorage.setItem('roomfire.token', s); return s; } catch { return make(); } })();

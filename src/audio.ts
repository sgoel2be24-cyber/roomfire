/** All sounds are made on the fly, so there is nothing to download and no licence to worry about. */
let ctx: AudioContext | null = null, out: GainNode, noise: AudioBuffer; let muted = false;
export function unlock() {
  if (!ctx) { ctx = new AudioContext({ latencyHint: 'interactive' }); const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; out = ctx.createGain(); out.gain.value = muted ? 0 : .9; out.connect(comp); comp.connect(ctx.destination); noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
export function mute(m: boolean) { muted = m; if (ctx) out.gain.value = m ? 0 : .9; }
function hiss(at: number, dur: number, vol: number, f0: number, f1: number, type: BiquadFilterType = 'lowpass', q = .7) { const s = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain(); s.buffer = noise; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + dur); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(.0008, at + dur); s.connect(f).connect(g).connect(out); s.start(at, Math.random() * .4, dur + .02); }
function tone(at: number, dur: number, vol: number, f0: number, f1 = f0, type: OscillatorType = 'sine') { const o = ctx!.createOscillator(), g = ctx!.createGain(); o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur); g.gain.setValueAtTime(.0008, at); g.gain.exponentialRampToValueAtTime(vol, at + .004); g.gain.exponentialRampToValueAtTime(.0008, at + dur); o.connect(g).connect(out); o.start(at); o.stop(at + dur + .02); }
const play = (f: (t: number) => void) => () => { if (ctx?.state === 'running') f(ctx.currentTime + .002); };
export const sfx = {
  shot: play(t => { const k = .92 + Math.random() * .16; hiss(t, .05, .85, 9000 * k, 1800, 'highpass'); hiss(t, .17, .95, 5200 * k, 260); tone(t, .11, .85, 190 * k, 48, 'triangle'); hiss(t + .03, .32, .13, 1500, 200); }),
  dry: play(t => hiss(t, .03, .35, 3800, 2600, 'bandpass', 3)),
  magOut: play(t => { hiss(t, .05, .4, 2600, 1300, 'bandpass', 4); hiss(t + .07, .09, .18, 1800, 700, 'bandpass', 2); }), magIn: play(t => { hiss(t, .045, .55, 1700, 900, 'bandpass', 3); tone(t, .05, .3, 210, 120, 'square'); }), bolt: play(t => { hiss(t, .05, .45, 3400, 2200, 'bandpass', 4); hiss(t + .1, .05, .6, 2200, 3600, 'bandpass', 4); }),
  hit: play(t => { tone(t, .05, .4, 1900, 1500, 'triangle'); }), head: play(t => { tone(t, .06, .42, 2500, 2100, 'triangle'); tone(t + .05, .08, .34, 3200, 3000, 'triangle'); }), kill: play(t => { tone(t, .1, .4, 880); tone(t + .09, .1, .4, 1175); tone(t + .18, .24, .42, 1760); }),
  hurt: play(t => { tone(t, .16, .85, 130, 48, 'sine'); hiss(t, .11, .5, 900, 180); }), out: play(t => { tone(t, .55, .5, 420, 70, 'sawtooth'); hiss(t, .5, .3, 1200, 90); }), back: play(t => { tone(t, .13, .3, 523); tone(t + .11, .22, .32, 784); }),
  thump: play(t => { tone(t, .16, .9, 150, 46, 'triangle'); hiss(t, .09, .7, 1400, 260); hiss(t + .05, .3, .12, 900, 200); }),
  whistle: play(t => { tone(t, .75, .3, 1900, 520); tone(t, .75, .12, 2850, 780); }),
  boom: (near: number) => play(t => { hiss(t, .06, .9 * near, 5200, 900); hiss(t, 1.1, near, 1500, 45); tone(t, .7, near, 95, 26, 'sine'); hiss(t + .12, 1.5, .3 * near, 420, 60); })(),
  beep: play(t => tone(t, .11, .34, 740)), go: play(t => { tone(t, .42, .42, 1480); tone(t, .42, .2, 740); }), win: play(t => [523, 659, 784, 1047].forEach((f, i) => tone(t + i * .12, .34, .34, f, f, 'triangle'))), lose: play(t => [440, 370, 294].forEach((f, i) => tone(t + i * .17, .34, .3, f, f, 'triangle'))),
};

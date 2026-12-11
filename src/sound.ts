// Tiny WebAudio synth: no audio files to load. Sounds only ever play on a user tap, and only after the
// visitor turns them on (off by default since the Dec 2026 redesign).
let ctx: AudioContext | null = null;
const KEY = 'bh-sound';
export const soundOn = () => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } };
export const setSound = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ } };
function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}
function tone(type: OscillatorType, f0: number, f1: number, dur: number, vol = 0.15, vib = 0, delay = 0) {
  if (!soundOn()) return;
  const a = ac(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (vib) {
    const l = a.createOscillator(); const lg = a.createGain();
    l.frequency.value = vib; lg.gain.value = f0 * 0.04; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur);
  }
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
export const pop = () => tone('sine', 700, 260, 0.09, 0.12);
export const boing = () => { tone('triangle', 180, 520, 0.18, 0.16, 22); tone('triangle', 520, 160, 0.4, 0.14, 22, 0.16); };
export const ding = () => { tone('sine', 1320, 1318, 1.1, 0.14); tone('sine', 1980, 1978, 0.8, 0.06); };
export const whistle = () => tone('sine', 1500, 220, 0.8, 0.14, 9);
export const lock = () => { tone('sine', 520, 900, 0.07, 0.09); tone('sine', 900, 900, 0.09, 0.05, 0, 0.05); };

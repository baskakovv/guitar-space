// Фальшивый микрофон для разработки и тестов: тот же интерфейс, что у createMic.
import { OPEN_STRINGS, midiToFreq } from '../core/notes.js';
import { createBus, noteFromFreq } from './mic-bus.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function createFakeMic() {
  const bus = createBus();
  const mic = {
    state: 'off',
    muted: false,
    stream: null,
    async start() { mic.state = 'ok'; return 'ok'; },
    on: bus.on,
    mute() { mic.muted = true; },
    unmute() { mic.muted = false; },
    emitFreq(freq) {
      if (mic.muted) return;
      const tMs = now();
      const n = noteFromFreq(freq);
      bus.emit('level', { rms: 0.1 });
      bus.emit('onset', { tMs, freq, rms: 0.1 });
      bus.emit('note', { ...n, clarity: 0.95, rms: 0.1, tMs });
    },
    emitString(n) {
      const s = OPEN_STRINGS[n - 1];
      if (!s) throw new Error(`Нет струны ${n}`);
      mic.emitFreq(midiToFreq(s.midi));
    },
    emitClap() {
      if (mic.muted) return;
      bus.emit('level', { rms: 0.3 });
      bus.emit('onset', { tMs: now(), freq: null, rms: 0.3 });
    },
  };
  return mic;
}

// Клавиши 1–6 → струны, пробел → хлопок. Возвращает функцию отписки.
export function bindDevKeys(fakeMic, target = window) {
  const handler = (e) => {
    const tag = String(e.target?.tagName ?? '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
    if (e.defaultPrevented) return;
    if (e.key >= '1' && e.key <= '6' && e.key.length === 1) { e.preventDefault?.(); fakeMic.emitString(Number(e.key)); }
    else if (e.key === ' ') { e.preventDefault?.(); fakeMic.emitClap(); }
  };
  target.addEventListener('keydown', handler);
  return () => target.removeEventListener('keydown', handler);
}

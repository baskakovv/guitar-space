// Общая шина событий и расчёт ноты для настоящего и фальшивого микрофона.
import { freqToMidi } from '../core/notes.js';

export function createBus() {
  const subs = { note: new Set(), onset: new Set(), level: new Set() };
  return {
    on(type, fn) {
      const set = subs[type];
      if (!set) throw new Error(`Неизвестное событие микрофона: ${type}`);
      set.add(fn);
      return () => set.delete(fn);
    },
    emit(type, ev) {
      for (const fn of [...subs[type]]) {
        try { fn(ev); } catch (e) { console.error(e); }
      }
    },
  };
}

export function noteFromFreq(freq) {
  const m = freqToMidi(freq);
  const midi = Math.round(m);
  return { freq, midi, cents: (m - midi) * 100 };
}

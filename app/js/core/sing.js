// Пение: голос держит ноту — ракета долетает до звезды. Октава не важна: у ребёнка и папы голоса разные.
import { freqToMidi } from './notes.js';

const SLIP_MS = 150;            // голос дрогнул: короче этого удержание не теряется
export const GIVE_UP_MS = 12000; // столько ждём одну ноту, потом летим дальше

/**
 * createSing({midis, holdMs, cents}) → {begin(tMs), feed(freq, tMs) → {height, on, done}, tick(tMs) → {gaveUp}, current(), result()}.
 * height — сколько полутонов голос выше (+) или ниже (−) ноты, от −6 до 6. begin — с какого момента ждём текущую ноту.
 */
export function createSing({ midis, holdMs = 600, cents = 80 }) {
  let idx = 0, held = 0, lastOn = null, since = 0, hits = 0;
  const next = (t) => { idx++; held = 0; lastOn = null; since = t; };
  return {
    begin(t) { since = t; held = 0; lastOn = null; },
    feed(freq, t) {
      if (idx >= midis.length || !(freq > 0)) return { height: 0, on: false, done: false };
      let height = freqToMidi(freq) - midis[idx];
      height -= 12 * Math.round(height / 12);
      const on = Math.abs(height) * 100 <= cents;
      if (lastOn !== null && t - lastOn > SLIP_MS) { held = 0; lastOn = null; }
      if (on) { if (lastOn !== null) held += t - lastOn; lastOn = t; }
      const done = held >= holdMs;
      if (done) { hits++; next(t); }
      return { height, on, done };
    },
    tick(t) {
      if (idx >= midis.length || t - since < GIVE_UP_MS) return { gaveUp: false };
      next(t);
      return { gaveUp: true };
    },
    current: () => (idx < midis.length ? { idx, midi: midis[idx], progress: Math.min(1, held / holdMs) } : null),
    result: () => hits / midis.length,
  };
}

// Игра «Метеориты»: на корабль падают ноты, верная нота сбивает свой метеорит. Чистая логика на часах игры; рисует steps/meteors.js.
import { sfToMidi } from './notes.js';
import { kidPlayed } from './match.js';

export const MAX_FALLS = 3;   // столько раз метеорит возвращается, потом пролетает мимо: игра не должна стать ловушкой
const SLOWER = 1.3;
const GAP = 0.55;             // следующий метеорит — когда прошлый пролетел чуть больше половины
const MAX_ACTIVE = 2;
const RING_MS = 900;          // сбитая нота ещё звенит: повторный отклик не ошибка

function shuffleRounds(targets, rounds, seed) {
  let x = (seed * 2654435761 + 1) >>> 0;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  const uniq = [...new Set(targets)], out = [];
  let bag = [];
  while (out.length < rounds) {
    if (!bag.length) bag = [...uniq];
    const ok = bag.filter((t) => t !== out.at(-1)), from = ok.length ? ok : uniq.filter((t) => t !== out.at(-1));
    const pick = from.length ? from[Math.floor(rnd() * from.length)] : uniq[0];
    out.push(pick); const i = bag.indexOf(pick); if (i >= 0) bag.splice(i, 1);
  }
  return out;
}

/**
 * createMeteors({targets: ['1-0', …], rounds, fallMs, seed}) → {order(), tick(tMs) → {born, fallen}, feed(freq, tMs) → {hit, wrong},
 * hitLowest(tMs), pause(tMs), resume(tMs), view() → {active: [{id, sf, y 0..1, lane, falls, fallMs}], done, rounds, finished}, score()}.
 */
export function createMeteors({ targets, rounds, fallMs, seed = 0 }) {
  const order = shuffleRounds(targets, rounds, seed);
  const queue = order.map((sf, i) => ({ id: i + 1, sf, fallMs, falls: 0, clean: true, lane: 0 }));
  let active = [], done = 0, first = 0, now = 0, held = 0, pausedAt = null, lastBorn = -Infinity, lane = seed % 4, lastHit = null;
  const y = (m) => Math.min(1, Math.max(0, (now - m.born) / m.fallMs));
  const clock = (t) => (pausedAt ?? t) - held;
  const low = (list) => list.reduce((a, m) => (!a || y(m) > y(a) ? m : a), null);
  const drop = (m) => { active = active.filter((x) => x !== m); done++; };
  const shot = (m) => { if (m.clean) first++; drop(m); lastHit = { midi: sfToMidi(m.sf), at: now }; return m; };
  return {
    order: () => [...order],
    tick(t) {
      now = clock(t);
      const fallen = active.filter((m) => y(m) >= 1), born = [];
      for (const m of fallen) {
        m.clean = false; m.falls++;
        if (m.falls >= MAX_FALLS) { drop(m); continue; }
        active = active.filter((x) => x !== m);
        queue.splice(Math.min(1, queue.length), 0, { ...m, fallMs: m.fallMs * SLOWER }); // вернётся через одного, помедленнее
      }
      if (queue.length && (!active.length || (active.length < MAX_ACTIVE && now - lastBorn >= active[0].fallMs * GAP))) {
        const m = queue.shift(); lane = (lane + 1 + (m.id % 2)) % 4;
        m.born = now; m.lane = lane; lastBorn = now; active.push(m); born.push(m);
      }
      return { born, fallen };
    },
    feed(freq, t) {
      now = clock(t);
      if (!(freq > 0) || pausedAt !== null) return { hit: null, wrong: null };
      const hit = low(active.filter((m) => kidPlayed(freq, [sfToMidi(m.sf)])));
      if (hit) return { hit: shot(hit), wrong: null };
      if (lastHit && now - lastHit.at < RING_MS && kidPlayed(freq, [lastHit.midi])) return { hit: null, wrong: null };
      const wrong = low(active); if (wrong) wrong.clean = false;
      return { hit: null, wrong };
    },
    hitLowest(t) { now = clock(t); const m = low(active); return m ? shot(m) : null; },
    pause(t) { if (pausedAt === null) pausedAt = t; },
    resume(t) { if (pausedAt === null) return; held += t - pausedAt; pausedAt = null; },
    view: () => ({ active: active.map((m) => ({ id: m.id, sf: m.sf, y: y(m), lane: m.lane, falls: m.falls, fallMs: m.fallMs })), done, rounds, finished: done >= rounds }),
    score: () => first / rounds,
  };
}

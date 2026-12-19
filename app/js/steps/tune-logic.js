// Логика тюнера «сам узнаёт струну» (docs/superpowers/specs/2026-12-19-tyuner-design.md).
// Дёрнул любую струну — замеры идут к ней; никакого «по очереди». Звук — подряд идущие замеры одной струны без паузы.
//  • стрелка — медиана последних `window` замеров звука (живая с первого замера, включая всплеск атаки);
//  • коридор — мин./макс. сглаженных (медиана трёх) значений звука: один выброс его не расширяет;
//  • ✓ — по успокоившейся части звука (после settleMs): держится в ±okCents (гистерезис до ±keepCents) holdMs;
//    съехала дальше ±keepCents на holdMs — ✓ снимается («по последнему звуку»);
//  • quiet() — итог затихшего звука: медиана успокоившейся части и коридор (стрелка остаётся на нём, а не в нуле);
//  • обертон: замер ровно на октаву выше низкой струны (микрофон планшета часто слышит так шестую) — это она;
//    на октаву ниже для нового звука не сворачиваем: иначе шестая, опущенная на тон (ре), прочиталась бы настроенной четвёртой;
//  • чужая струна посреди звука: один замер — выброс, два подряд — новый звук;
//  • guard(until) — пока звенит «дзынь», замеры дальше guardCents от звучащей струны отбрасываются.
import { OPEN_STRINGS, midiToFreq } from '../core/notes.js';

const freqOf = (s) => midiToFreq(OPEN_STRINGS[s - 1].midi);
const centsTo = (freq, s) => 1200 * Math.log2(freq / freqOf(s));
// нижняя медиана — всегда настоящий замер
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[(b.length - 1) >> 1]; };

/** Ближайшая открытая струна → {string, cents} или null (дальше maxCents от любой): прямо или как обертон (октава вверх) более низкой. */
export function nearestString(freq, { maxCents = 300 } = {}) {
  let best = null;
  for (const fold of [0, 1200]) {
    for (let s = 6; s >= 1; s--) {
      const cents = centsTo(freq, s) - fold;
      if (!best || Math.abs(cents) < Math.abs(best.cents) - 1e-9) best = { string: s, cents };
    }
  }
  return Math.abs(best.cents) <= maxCents ? best : null;
}

/** К уже звучащей струне s — с поправкой на ошибку определителя высоты ровно на октаву (вверх или вниз). */
function foldedTo(freq, s) {
  let c = centsTo(freq, s);
  for (const o of [1200, -1200]) if (Math.abs(c - o) <= 150) { c -= o; break; }
  return c;
}

/**
 * createTuneLogic({need}) → {feed, pluck, quiet, guard, checked, allDone, need}
 * feed({freq, tMs}) → null (замер отброшен) | {string, cents, state:'ok'|'low'|'high', far, range:{min,max}, checked?, lost?, allDone?}
 * need — струны, которые надо настроить (allDone — у всех ✓); узнаются и показываются все шесть.
 */
export function createTuneLogic({ need = [6, 5, 4, 3, 2, 1], okCents = 10, keepCents = 15, settleMs = 300, holdMs = 500, gapMs = 400, window = 5, farCents = 100, guardCents = 60, sameCents = 120 } = {}) {
  const done = new Set();
  let snd = null; // текущий звук: {s, t0, lastT, raw:[{t,c}], min, max, liveOk, inOk, okSince, offSince}
  let pending = null, replug = false, guardUntil = -Infinity, allWas = false;
  const start = (s, t) => { snd = { s, t0: t, lastT: t, raw: [], min: Infinity, max: -Infinity, liveOk: false, inOk: false, okSince: null, offSince: null }; };
  const live = () => median(snd.raw.slice(-window).map((x) => x.c));
  const settled = () => snd.raw.filter((x) => x.t - snd.t0 >= settleMs);
  const isAll = () => need.every((s) => done.has(s));

  function feed({ freq, tMs }) {
    if (!(freq > 0)) return null;
    if (snd && tMs - snd.lastT > gapMs) snd = null; // пауза: следующий звук — новый
    const cur = snd?.raw.length ? live() : null;
    let s = null, c = null;
    if (cur != null) { const fc = foldedTo(freq, snd.s); if (Math.abs(fc - cur) <= sameCents) { s = snd.s; c = fc; } }
    if (tMs < guardUntil && (s == null || Math.abs(c - cur) > guardCents)) return null; // звон «дзынь»
    if (s == null) {
      const n = nearestString(freq);
      if (!n) return null; // не струна гитары
      if (snd && !replug && pending !== n.string) { pending = n.string; return null; } // посреди звука: ждём второй такой же замер
      s = n.string; c = n.cents; start(s, tMs);
    } else if (replug) start(s, tMs); // новый щипок той же струны
    replug = false; pending = null;
    snd.lastT = tMs;
    snd.raw.push({ t: tMs, c });
    const sm = median(snd.raw.slice(-3).map((x) => x.c));
    snd.min = Math.min(snd.min, sm); snd.max = Math.max(snd.max, sm);
    const cents = live(), a = Math.abs(cents);
    const state = a <= (snd.liveOk ? keepCents : okCents) ? 'ok' : cents < 0 ? 'low' : 'high';
    snd.liveOk = state === 'ok';
    const out = { string: s, cents, state, far: a > farCents, range: { min: snd.min, max: snd.max } };
    const st = settled(); // ✓ — только по успокоившейся части
    if (st.length) {
      const sc = Math.abs(median(st.slice(-window).map((x) => x.c)));
      snd.inOk = sc <= (snd.inOk ? keepCents : okCents);
      snd.okSince = snd.inOk ? (snd.okSince ?? tMs) : null;
      snd.offSince = sc > keepCents ? (snd.offSince ?? tMs) : null;
      if (snd.inOk && !done.has(s) && tMs - snd.okSince >= holdMs) { done.add(s); out.checked = s; }
      if (snd.offSince != null && done.has(s) && tMs - snd.offSince >= holdMs) { done.delete(s); out.lost = s; }
    }
    const all = isAll();
    if (all && !allWas) out.allDone = true;
    allWas = all;
    return out;
  }

  return {
    feed,
    /** Ухо услышало новый щипок: следующий замер начинает новый звук (коридор и успокоение — заново). */
    pluck() { if (snd) replug = true; },
    /** Итог последнего звука: медиана успокоившейся части (короткий звук — всего звука) и коридор; звука не было — null. */
    quiet() {
      if (!snd?.raw.length) return null;
      const st = settled(), cents = median((st.length ? st : snd.raw).map((x) => x.c)), a = Math.abs(cents);
      return { string: snd.s, cents, state: a <= okCents ? 'ok' : cents < 0 ? 'low' : 'high', far: a > farCents, range: { min: snd.min, max: snd.max } };
    },
    /** До untilMs замеры дальше guardCents от звучащей струны отбрасываются (звон «дзынь» после ✓). */
    guard(untilMs) { guardUntil = untilMs; },
    checked: () => new Set(done),
    allDone: isAll,
    need: () => [...need],
  };
}

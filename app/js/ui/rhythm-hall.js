// Репетиционная: уровни ритма капитана, уровни папы и дуэль. Логика — core/rhythm-hall.js, рекорды — progress.rhythm.
import { h, registerScreen, showScreen } from './screens.js';
import { playLesson } from './lesson-player.js';
import { parseRhythm } from '../core/rhythm.js';
import { isOpen, openLevels, levelStep, duel, OPEN_STARS } from '../core/rhythm-hall.js';
import { recordRhythm } from '../store/progress.js';
import { starsForAccuracy } from '../core/judge.js';

const TABS = [['kid', '🧑‍🚀 Капитан'], ['dad', '👨 Папа'], ['duel', '⚔️ Дуэль']];
const WHO = { kid: '🧑‍🚀 Капитан', dad: '👨 Папа' };
const ROUNDS = 4;
const starsText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Рисунок уровня одной полоской: длина кусочка — длительность, пустой — тишина, черта — новый такт. */
function strip(level) {
  const p = parseRhythm(level.pattern, { meter: level.meter });
  return h('span', { class: 'rh-strip', 'aria-hidden': 'true' }, ...p.notes.map((n) => {
    const i = h('i', { class: `${n.rest ? 'rest' : `d${String(n.dur * 2)}`}${n.beat > 0 && n.beat % level.meter === 0 ? ' rh-nb' : ''}` });
    i.style.flexGrow = String(n.dur);
    return i;
  }));
}

/** Экран целиком. play и go подменяются в тестах. Промис — до ухода с экрана не ждём, всё живёт на кнопках. */
export async function hallRun(el, { tab = 'kid' } = {}, app, { play = playLesson, go = showScreen, signal, pause = 700 } = {}) {
  const L = app.content.common.hall, R = app.content.rhythms;
  const gone = () => Boolean(signal?.aborted);
  const say = (line) => app.akkordiy.say(line);
  let busy = false;

  function frame(active, ...kids) {
    if (gone()) return;
    const tabs = TABS.map(([id, text]) => h('button', { class: `rh-tab${id === active ? ' on' : ''}`, onclick: () => open(id) }, text));
    el.replaceChildren(h('div', { class: 'topbar rh-top' }, h('button', { class: 'btn btn-ghost', onclick: () => go('home') }, '◀ Домой'), h('div', { class: 'rh-tabs' }, ...tabs)),
      h('div', { class: 'my' }, h('div', { class: 'my-body' }, ...kids)));
  }
  function open(id) { if (busy || gone()) return; if (id === 'duel') duelStart(); else levels(id); }

  // ---------- уровни ----------
  function levels(who, fresh = null) {
    const s = app.progress.get(), list = R[who] ?? [];
    app.akkordiy.pose('explain');
    const cards = list.map((l, i) => {
      const can = isOpen(s, who, list, i), rec = s.rhythm?.[who]?.[l.id];
      return h('button', { class: `rh-card${can ? '' : ' off'}${l.id === fresh ? ' fresh' : ''}`, 'data-level': l.id, onclick: () => (can ? playLevel(who, l) : say(L.locked)) },
        h('span', { class: 'rh-num' }, can ? String(i + 1) : '🔒'), h('span', { class: 'rh-title' }, l.title),
        h('span', { class: 'rh-stars' }, rec ? starsText(rec.stars) : can ? '☆☆☆' : ''), strip(l));
    });
    frame(who, h('div', { class: 'rh-grid' }, ...cards));
  }
  async function playLevel(who, level) {
    if (busy) return;
    busy = true;
    el.replaceChildren();
    const res = await play('RHYTHM', { el, inline: { id: 'RHYTHM', steps: [levelStep(who, level, L)] }, guest: who === 'dad', bgFrom: 'K1', signal, backLabel: '◀ Репетиционная' }, app);
    busy = false;
    if (gone()) return;
    const acc = res.finished ? res.scores?.[0] ?? null : null, opened = () => openLevels(app.progress.get(), who, R[who]).length, before = opened();
    if (acc !== null) app.progress.update((s) => recordRhythm(s, who, level.id, acc));
    levels(who, level.id);
    if (acc === null) return;
    if (opened() > before) { app.audio.synth.chime('star'); app.akkordiy.pose('celebrate'); await say(L.up); } else if (starsForAccuracy(acc) < OPEN_STARS) await say(L.more);
  }

  // ---------- дуэль ----------
  function board(d, t) {
    const sc = d.score();
    return h('div', { class: 'rh-board' }, ...['kid', 'dad'].map((w) => {
      const fill = h('i', { class: 'rh-fill' }); fill.style.height = `${Math.round(sc[w] * 100)}%`;
      return h('div', { class: `rh-side ${w}${t?.who === w ? ' on' : ''}` }, h('div', { class: 'rh-tube' }, fill), h('b', {}, `${Math.round(sc[w] * 100)} %`), h('span', {}, WHO[w]));
    }));
  }
  function duelStart() {
    const s = app.progress.get();
    const d = duel({ rounds: ROUNDS, seed: Math.floor(Math.random() * 1e9), levels: { kid: openLevels(s, 'kid', R.kid), dad: openLevels(s, 'dad', R.dad) } });
    say(L.duel);
    duelTurn(d);
  }
  function duelTurn(d) {
    const t = d.turn();
    if (!t) return duelEnd(d);
    app.akkordiy.pose('guitar');
    const ready = h('button', { class: 'btn btn-gold btn-huge', 'data-main': true, onclick: () => duelPlay(d, t) }, '👆 Готов!');
    frame('duel', h('div', { class: 'rh-duel' }, board(d, t), h('div', { class: 'rh-turn' }, h('div', { class: 'rh-round' }, `Круг ${t.round} из ${ROUNDS}`), h('div', { class: `rh-who ${t.who}` }, `Ходит ${t.who === 'kid' ? 'капитан' : 'папа'}`), strip(t.level), ready)));
  }
  async function duelPlay(d, t) {
    if (busy) return;
    busy = true;
    el.replaceChildren();
    const res = await play('RHYTHM', { el, inline: { id: 'RHYTHM', steps: [levelStep(t.who, t.level, L, { duel: true })] }, guest: true, bgFrom: 'K1', signal, backLabel: '◀ Репетиционная' }, app);
    busy = false;
    if (gone()) return;
    if (!res.finished) return levels('kid');
    d.add(res.scores?.[0] ?? null);
    duelTurn(d);
  }
  async function duelEnd(d) {
    const w = d.winner();
    frame('duel', h('div', { class: 'rh-duel' }, board(d, w === 'draw' ? null : { who: w }), h('div', { class: 'rh-turn' },
      h('div', { class: `rh-who ${w}` }, w === 'draw' ? '🤝 Ничья!' : `🏆 ${w === 'kid' ? 'Капитан победил!' : 'Победил папа!'}`), h('button', { class: 'btn btn-gold btn-huge', onclick: () => duelStart() }, '🔁 Ещё раз'))));
    app.akkordiy.pose('celebrate'); app.audio.synth.chime('star');
    await sleep(pause);
    if (!gone()) await say({ kid: L.winKid, dad: L.winDad, draw: L.draw }[w]);
  }

  if (!R?.kid?.length) return frame('kid', h('div', { class: 'al-empty my-empty' }, 'Уровни скоро появятся!'));
  open(tab);
  if (tab !== 'duel') say(L.intro);
}

let abort = null;
export function registerRhythmHall() {
  registerScreen('rhythm', {
    mount(el, params, app) { abort = new AbortController(); return hallRun(el, params, app, { signal: abort.signal }); },
    unmount() { abort?.abort(); abort = null; },
  });
}

// Машинное отделение: перед новым уроком знакомые игры наполняют бак. Логика — core/fuel.js, бак — progress.fuel.
import { h, registerScreen, showScreen } from './screens.js';
import { playLesson } from './lesson-player.js';
import { fuelNeed, creditSec, buildFuelRun } from '../core/fuel.js';
import { addFuel } from '../store/progress.js';

const MAX_GAMES = 8; // больше не держим: если оценок нет вовсе, ребёнок всё равно летит дальше
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tank() {
  const fill = h('div', { class: 'fuel-fill' }), text = h('div', { class: 'fuel-text' });
  const el = h('div', { class: 'fuel-tank' }, fill, text);
  return { el, set(sec, need) {
    const pct = need > 0 ? Math.min(100, Math.round((sec / need) * 100)) : 100;
    fill.style.height = `${pct}%`; text.textContent = `${pct} %`; el.classList.toggle('full', pct >= 100);
  } };
}

/** Заправка до полного бака, затем урок `then`. play, clock, go и pause подменяются в тестах. */
export async function fuelRun(el, { then }, app, { play = playLesson, clock = () => performance.now(), go = showScreen, signal, pause = 700 } = {}) {
  const C = app.content.common.fuel, dateISO = app.today();
  const need = fuelNeed(app.progress.get(), dateISO), have = () => app.progress.get().fuel?.sec ?? 0;
  const gone = () => Boolean(signal?.aborted);
  const say = async (line) => { const p = app.akkordiy.say(line); await (app.silent ? Promise.race([p, sleep(Math.min(900, pause))]) : p); };
  const toLesson = () => go('lesson', { lessonId: then });

  const gauge = tank();
  const home = h('button', { class: 'btn btn-ghost', onclick: () => go('home', {}) }, '◀ Домой');
  const start = h('button', { class: 'btn btn-gold btn-huge fuel-start' }, '⛽ Заправить корабль');
  const room = (...kids) => { gauge.set(have(), need); el.replaceChildren(h('div', { class: 'topbar' }, home, h('h1', { class: 'screen-title' }, 'Машинное отделение')), h('div', { class: 'fuel-room' }, gauge.el, ...kids)); };

  const ids = Object.keys(app.progress.get().done ?? {});
  const lessons = {};
  await Promise.all(ids.map(async (id) => { try { lessons[id] = await app.content.lesson(id); } catch { /* урока больше нет — повторим другие */ } }));
  if (gone()) return;
  let seed = Object.values(app.progress.get().done ?? {}).filter((d) => d.first === dateISO).length * 2; // первый набор — с любимой песней
  const nextRun = () => buildFuelRun(app.progress.get(), { lessons, dateISO, seed: seed++, lines: C });
  let queue = nextRun();
  if (!queue.length) return toLesson();

  app.akkordiy.pose('guitar');
  const pressed = new Promise((r) => start.addEventListener('click', r));
  room(start);
  say(C.intro);
  await pressed;

  for (let n = 0; n < MAX_GAMES && have() < need; n++) {
    if (gone()) return;
    if (!queue.length) queue = nextRun();
    const step = queue.shift();
    el.replaceChildren();
    const t0 = clock();
    const res = await play('FUEL', { el, inline: { id: 'FUEL', steps: [step] }, bgFrom: step.type === 'melt' ? 'Z1' : then, signal, backLabel: '◀ Домой' }, app);
    if (gone()) return;
    if (!res.finished) return go('home', {}); // у одноразового урока left всегда true, доигран он или нет, говорит finished
    const sec = creditSec({ score: res.scores?.[0] ?? null, elapsedSec: (clock() - t0) / 1000, micOk: app.mic.state === 'ok' });
    room();
    if (sec > 0) { app.progress.update((s) => addFuel(s, sec)); gauge.set(have(), need); app.audio.synth.chime('success'); }
    if (have() < need && n < MAX_GAMES - 1) { await say(C.more); await sleep(pause); }
  }
  if (gone()) return;
  if (have() < need) app.progress.update((s) => addFuel(s, need - have()));
  gauge.set(have(), need);
  app.akkordiy.pose('celebrate');
  await say(C.full); await sleep(pause);
  if (!gone()) return toLesson();
}

let abort = null;
export function registerFuel() {
  registerScreen('fuel', {
    mount(el, params, app) { abort = new AbortController(); return fuelRun(el, params, app, { signal: abort.signal }); },
    unmount() { abort?.abort(); abort = null; },
  });
}

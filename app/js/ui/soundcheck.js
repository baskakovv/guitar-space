// Экран «Проверка звука» (для папы, открывается из панели родителя): убеждаемся, что микрофон слышит только гитару.
// 1) ≈ 8 с приложение говорит, делает «вжух» и играет кусочек оркестра — ребёнок молчит: меряем задержку, подавление
//    эха (ERLE) и ложные «ноты». 2) «Сыграй первую струну пять раз, пока я играю» — считаем, сколько E4 услышано.
// Итог крупно и в settings.aec. С ?silent=1 звук не играет: экран показывает, что прозвучало бы, и считает по
// фальшивому микрофону (клавиши разработчика).
import { h, registerScreen, showScreen } from './screens.js';

// Реплики Аккордия (контролёр перенесёт в common.json и озвучит)
export const SOUNDCHECK_LINES = {
  intro: { id: 'sc_intro', text: 'Проверим звук! Сейчас я поговорю и поиграю, а ты пока не трогай струны.' },
  listen: { id: 'sc_listen', text: 'Пять, четыре, три, два, один — взлетаем! Слушаю, как звучит наш корабль.' },
  play: { id: 'sc_play', text: 'Сыграй первую струну пять раз, пока я играю.' },
  good: { id: 'sc_good', text: 'Отлично! Тебя я слышу, а себя — нет. Можно играть вместе!' },
  bad: { id: 'sc_bad', text: 'Я немного путаюсь в звуках. Посмотри с папой подсказки внизу.' },
  phones: { id: 'sc_phones', text: 'В наушниках я и так слышу только гитару. Проверка не нужна!' },
};

const E4 = 329.63;
const TARGET = 5;
const LISTEN_SEC = 8;
const PLAY_SEC = 14;
const GOOD_ERLE_DB = 15;
const KID_RANGE = [40, 64]; // открытые струны E2…E4: мелодия приложения звучит выше

// Кусочек «оркестра» (в долях от начала, секунды): бас, аккорды, мелодия колокольчиком, метроном.
// Есть и щипки E4/G3 — в регистре ребёнка: эхо таких нот не должно считаться его игрой.
function orchestra(t0) {
  const ev = [];
  const beat = 0.6;
  const bass = [40, 43, 45, 40, 40, 43, 47, 40];
  const melody = [76, 79, 81, 79, 76, 74, 76, 79];
  for (let i = 0; i < 8; i++) {
    const t = t0 + i * beat;
    ev.push({ t, kind: 'click', accent: i % 4 === 0 });
    ev.push({ t, kind: 'pluck', midi: bass[i], gain: 0.28 });
    if (i % 2 === 1) for (const m of [52, 55, 59]) ev.push({ t: t + 0.02, kind: 'pluck', midi: m, gain: 0.12 });
    ev.push({ t: t + beat / 2, kind: 'bell', midi: melody[i], gain: 0.2 });
  }
  ev.push({ t: t0 + 2.1, kind: 'pluck', midi: 64, gain: 0.25 });
  ev.push({ t: t0 + 3.9, kind: 'pluck', midi: 55, gain: 0.25 });
  return ev;
}

function accompaniment(t0, sec) {
  const ev = [];
  const tune = [64, 67, 69, 67, 64, 62, 64, 59]; // лёгкая мелодия — сыграется октавой выше (правило «вместе»)
  for (let i = 0; i * 0.9 < sec; i++) {
    ev.push({ t: t0 + i * 0.9, kind: 'lead', midi: tune[i % tune.length] });
    if (i % 2 === 0) ev.push({ t: t0 + i * 0.9, kind: 'click', accent: i % 4 === 0 });
  }
  return ev;
}

function play(synth, ev) {
  for (const e of ev) {
    if (e.kind === 'pluck') synth.pluck(e.midi, e.t, { gain: e.gain });
    else if (e.kind === 'bell') synth.bell(e.midi, e.t, { gain: e.gain, dur: 0.5 });
    else if (e.kind === 'click') synth.click(e.t, e.accent);
    else if (e.kind === 'lead') synth.lead(e.midi, e.t, { kidRange: KID_RANGE, gain: 0.18, dur: 0.6 });
  }
}

const near = (f, ref, c = 50) => f > 0 && Math.abs(1200 * Math.log2(f / ref)) <= c;
const fmt = (x) => (x == null ? '—' : String(Math.round(x)));
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));

let current = null;

function soundcheckScreen(el, params, app) {
  ensureStyles();
  const store = app.progress;
  const silent = Boolean(app.silent);
  const L = SOUNDCHECK_LINES;
  let dead = false;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!dead) fn(); }, ms); timers.add(t); };
  let offs = [];
  current = { destroy() { dead = true; timers.forEach(clearTimeout); offs.forEach((f) => f()); offs = []; } };

  app.akkordiy.pose('guitar');
  const back = () => showScreen('dad', { pass: true });
  el.append(h('div', { class: 'topbar' },
    h('button', { class: 'btn btn-ghost', onclick: back }, '⬅ Назад'),
    h('h1', { class: 'screen-title' }, 'Проверка звука')));
  const body = h('div', { class: 'panel sc-panel' });
  el.append(body);

  const headphones = () => store.get().settings.headphones === true;
  const setSetting = (k, v) => store.update((s) => ({ ...s, settings: { ...s.settings, [k]: v } }));
  const setHeadphones = (v) => setSetting('headphones', v);

  function phonesRow() {
    const sw = h('button', { class: `switch${headphones() ? ' on' : ''}`, role: 'switch', 'aria-checked': String(headphones()), 'aria-label': 'Играем в наушниках' });
    sw.addEventListener('click', () => { setHeadphones(!headphones()); intro(); });
    return h('div', { class: 'switch-row' }, sw, h('span', { class: 'switch-text' }, 'Играем в наушниках'));
  }

  function intro() {
    const last = store.get().settings.aec;
    fill(body, 
      h('p', { class: 'sc-lead' }, headphones()
        ? 'В наушниках микрофон слышит только гитару — эхо гасить не нужно.'
        : 'Восемь секунд Аккордий говорит и играет — Фёдор молчит. Потом он играет первую струну пять раз вместе с Аккордием.'),
      silent ? h('p', { class: 'sc-note' }, 'Тихий режим: звук не играет, экран показывает, что прозвучало бы.') : null,
      last ? h('p', { class: 'sc-note' }, `Прошлая проверка: эхо подавлено на ${fmt(last.erleDb)} дБ, ложных ${last.falseEvents}, нот ${last.heard} из ${TARGET}.`) : null,
      phonesRow(),
      h('div', { class: 'sc-actions' },
        headphones() ? null : h('button', { class: 'btn btn-gold', onclick: run }, '▶ Начать'),
        h('button', { class: 'btn btn-ghost', onclick: back }, 'Готово')),
    );
    if (headphones()) app.akkordiy.say(L.phones);
  }

  // ---- ход проверки ----
  const stat = { falseEvents: 0, heard: 0, erleDb: null, delayMs: null };
  const status = h('div', { class: 'sc-status' });
  const bar = h('div', { class: 'sc-bar' }, h('div', { class: 'sc-fill' }));
  const plan = h('ul', { class: 'sc-plan' });
  const live = h('div', { class: 'sc-live' });

  function paintLive() {
    const a = app.mic.aec;
    if (a?.erleDb != null) stat.erleDb = a.erleDb;
    if (a?.delayMs != null) stat.delayMs = a.delayMs;
    live.replaceChildren(
      h('span', {}, stat.erleDb == null ? 'Подавление эха: —' : `Подавление эха: ${fmt(stat.erleDb)} дБ`),
      h('span', {}, `Задержка: ${fmt(stat.delayMs)} мс`),
      h('span', {}, `Ложных: ${stat.falseEvents}`),
      h('span', {}, `Твои ноты: ${stat.heard} из ${TARGET}`));
  }
  function progress(frac) { bar.firstChild.style.width = `${Math.round(Math.min(1, frac) * 100)}%`; }

  async function run() {
    stat.falseEvents = 0; stat.heard = 0; stat.erleDb = null; stat.delayMs = null;
    plan.replaceChildren(...(silent
      ? ['фраза Аккордия', '«вжух» — шорох на секунду', 'оркестр восемь тактов: бас, аккорды, колокольчик, метроном', 'мелодия колокольчиком на октаву выше']
        .map((t) => h('li', {}, `Прозвучало бы: ${t}`))
      : []));
    fill(body, status, bar, live, plan);
    status.textContent = 'Слушаю эхо… Фёдор, не трогай струны';
    try { await app.mic.start?.(); } catch { /* проверим, что есть */ }
    if (dead) return;
    const ctx = app.audio.ctx;
    const synth = app.audio.synth;
    let phase = 'listen';
    offs.push(app.mic.on('onset', (e) => {
      if (phase === 'listen') {
        if (app.voice.source === 'speech') return; // голос браузера идёт мимо шины — его гасит только гейт «говорит»
        stat.falseEvents++;
      } else if (phase === 'play') {
        if (near(e.freq, E4)) stat.heard = Math.min(TARGET, stat.heard + 1);
        else if (e.freq) stat.falseEvents++;
        if (stat.heard >= TARGET) { phase = 'done'; later(finish, 600); }
      }
      paintLive();
    }));
    const tick = setInterval(paintLive, 250);
    offs.push(() => clearInterval(tick));
    paintLive();

    // 1) приложение говорит и играет, ребёнок молчит
    const t0 = (ctx?.currentTime ?? 0) + 0.2;
    if (!silent) {
      app.akkordiy.say(L.listen);
      synth.whoosh(t0 + 0.6);
      play(synth, orchestra(t0 + 1.8));
    }
    const start = performance.now();
    const step = () => {
      const s = (performance.now() - start) / 1000;
      if (phase === 'listen') progress(s / (LISTEN_SEC + PLAY_SEC));
      if (s < LISTEN_SEC) later(step, 200);
    };
    step();
    later(() => {
      // 2) ребёнок играет вместе с приложением
      phase = 'play';
      status.textContent = 'Сыграй первую струну пять раз!';
      if (!silent) {
        app.akkordiy.say(L.play);
        play(synth, accompaniment((ctx?.currentTime ?? 0) + 2.5, PLAY_SEC - 3));
      }
      const s0 = performance.now();
      const step2 = () => {
        if (phase !== 'play') return;
        const s = (performance.now() - s0) / 1000;
        progress((LISTEN_SEC + s) / (LISTEN_SEC + PLAY_SEC));
        if (s < PLAY_SEC) later(step2, 200); else { phase = 'done'; finish(); }
      };
      step2();
    }, LISTEN_SEC * 1000);
  }

  function finish() {
    if (dead) return;
    offs.forEach((f) => f()); offs = [];
    paintLive();
    const res = {
      delayMs: stat.delayMs, erleDb: stat.erleDb, falseEvents: stat.falseEvents, heard: stat.heard,
      ok: stat.falseEvents === 0 && stat.heard >= TARGET - 1 && (stat.erleDb ?? 0) >= GOOD_ERLE_DB,
      at: new Date().toISOString(),
    };
    setSetting('aec', res);
    showResult(res);
    if (!silent) app.akkordiy.say(res.ok ? L.good : L.bad);
  }

  function showResult(res) {
    const row = (ok, text) => h('div', { class: `sc-row ${ok ? 'ok' : 'bad'}` }, h('span', { class: 'sc-mark' }, ok ? '✓' : '✗'), h('span', {}, text));
    const erleOk = (res.erleDb ?? 0) >= GOOD_ERLE_DB;
    fill(body, 
      h('div', { class: 'sc-result' },
        row(erleOk, res.erleDb == null ? 'Эхо: не измерено' : `Эхо подавлено на ${fmt(res.erleDb)} дБ`),
        row(res.falseEvents === 0, `Ложных: ${res.falseEvents}`),
        row(res.heard >= TARGET - 1, `Твои ноты: ${res.heard} из ${TARGET}`)),
      res.delayMs != null ? h('p', { class: 'sc-note' }, `Звук от динамика до микрофона идёт ${fmt(res.delayMs)} мс.`) : null,
      res.ok ? null : h('ul', { class: 'sc-tips' },
        h('li', {}, 'Сделай звук планшета тише'),
        h('li', {}, 'Поверни планшет динамиком от гитары'),
        h('li', {}, 'Или играйте в наушниках — переключатель ниже')),
      h('div', { class: 'sc-actions' },
        h('button', { class: 'btn btn-gold', onclick: run }, '↻ Ещё раз'),
        h('button', { class: 'btn btn-teal', onclick: back }, '✓ Готово'),
        res.ok ? null : phonesRow()),
    );
  }

  // dev: ?dev=1&silent=1&screen=soundcheck&demo=good|bad — сразу экран итога (для снимков)
  if (app.dev && params.demo) {
    const good = params.demo !== 'bad';
    showResult({ delayMs: good ? 142 : 238, erleDb: good ? 27 : 9, falseEvents: good ? 0 : 3, heard: good ? 5 : 2, ok: good });
    return;
  }
  intro();
  if (!headphones() && !silent) app.akkordiy.say(L.intro);
}

function ensureStyles() {
  if (document.getElementById('sc-style')) return;
  const st = document.createElement('style');
  st.id = 'sc-style';
  st.textContent = `
body[data-screen=soundcheck] { --akk-h: 42vh; }
.screen-soundcheck { overflow-y: auto; }
.sc-panel { display: flex; flex-direction: column; gap: 22px; max-width: 860px; margin: 12px 0 12px auto; width: calc(100% - 25vw); box-sizing: border-box; }
.sc-lead { font-size: 30px; line-height: 1.3; margin: 0; }
.sc-note { font-size: 24px; opacity: .8; margin: 0; }
.sc-actions { display: flex; gap: 20px; flex-wrap: wrap; }
.sc-actions .btn { min-height: 84px; min-width: 220px; font-size: 30px; }
.sc-status { font-size: 36px; font-weight: 800; }
.sc-bar { height: 22px; border-radius: 11px; background: rgba(255,255,255,.15); overflow: hidden; }
.sc-fill { height: 100%; width: 0; background: linear-gradient(90deg, #3ddc84, #ffd60a); transition: width .2s; }
.sc-live { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 28px; font-size: 28px; font-weight: 700; }
.sc-plan { font-size: 24px; opacity: .85; margin: 0; padding-left: 28px; }
.sc-result { display: flex; flex-direction: column; gap: 14px; }
.sc-row { display: flex; align-items: center; gap: 22px; font-size: 44px; font-weight: 800; }
.sc-mark { width: 64px; height: 64px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 40px; flex: none; }
.sc-row.ok .sc-mark { background: #3ddc84; color: #0b1030; }
.sc-row.bad .sc-mark { background: #ff5a5a; color: #fff; }
.sc-tips { font-size: 28px; line-height: 1.4; margin: 0; padding-left: 32px; }
.sc-actions .switch-row { margin-left: auto; }
@media (max-height: 640px) { .sc-row { font-size: 32px; } .sc-mark { width: 48px; height: 48px; font-size: 28px; } .sc-panel { gap: 10px; margin-top: 4px; } .sc-result { gap: 8px; } .sc-tips { font-size: 24px; line-height: 1.3; } .sc-note { font-size: 22px; } .sc-actions .btn { min-width: 190px; min-height: 76px; font-size: 28px; } .sc-actions { gap: 14px; } }
`;
  document.head.append(st);
}

export function registerSoundcheck() {
  registerScreen('soundcheck', { mount: soundcheckScreen, unmount() { current?.destroy(); current = null; } });
}

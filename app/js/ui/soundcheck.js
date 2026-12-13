// Экран «Проверка звука» (для папы, открывается из панели родителя): убеждаемся, что микрофон слышит только гитару.
// 1) Аккордий говорит (ждём конца реплики), потом «вжух» и кусочек оркестра ≈ 8 с — ребёнок молчит: фильтр эха учится
//    (mic.listening(false)), меряем задержку и подавление. 2) «Сыграй первую струну пять раз, пока я играю» — считаем E4;
//    нужно 5 из 5. Пока Аккордий говорит, онсеты не считаются; цифры эха замораживаются после первой фазы.
// Итог — одна фраза + что делать (soundcheck-logic.js) и settings.aec. С ?silent=1 звук не играет: экран показывает,
// что прозвучало бы, и считает по фальшивому микрофону (клавиши разработчика).
// Реплики лежат в common.json (раздел soundcheck, id C-sc-*): их озвучивает контролёр.
import { h, registerScreen, showScreen } from './screens.js';
import { TARGET_NOTES as TARGET, GOOD_ERLE_DB, LISTEN_SEC, PLAY_SEC, verdictOf, showPhones, readAec, runSoundcheck } from './soundcheck-logic.js';
import { levelZone, heardText } from '../core/audio-input.js';

const SAY_MAX_MS = 15000; // реплика не закончилась (нет озвучки, молчит браузер) — идём дальше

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

const fmt = (x) => (x == null ? '—' : String(Math.round(x)));
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));

let current = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function soundcheckScreen(el, params, app) {
  ensureStyles();
  const store = app.progress;
  const silent = Boolean(app.silent);
  const L = app.content.common.soundcheck;
  let dead = false;
  let runId = 0;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!dead) fn(); }, ms); timers.add(t); };
  let offs = [];
  const stopListening = () => { offs.forEach((f) => f()); offs = []; };
  current = { destroy() { dead = true; runId++; timers.forEach(clearTimeout); stopListening(); app.mic.listening?.(false); } }; // ушли с экрана: никто не слушает — фильтр снова учится

  app.akkordiy.pose('guitar');
  const back = () => showScreen('dad', { pass: true });
  el.append(h('div', { class: 'topbar' },
    h('button', { class: 'btn btn-ghost', onclick: back }, '◀ Назад'),
    h('h1', { class: 'screen-title' }, 'Проверка звука')));
  const body = h('div', { class: 'panel sc-panel' });
  el.append(body);

  const headphones = () => store.get().settings.headphones === true;
  const setSetting = (k, v) => store.update((s) => ({ ...s, settings: { ...s.settings, [k]: v } }));
  const setHeadphones = (v) => setSetting('headphones', v);
  // Аккордий договорил (или мы в тихом режиме / нет озвучки: тогда не ждём дольше SAY_MAX_MS); таймер снимаем
  const sayDone = (key) => new Promise((resolve) => {
    const t = setTimeout(resolve, SAY_MAX_MS);
    Promise.resolve(app.akkordiy.say(L[key])).catch(() => {}).then(() => { clearTimeout(t); resolve(); });
  });
  const talking = () => app.voice.source != null;

  function phonesRow() {
    const sw = h('button', { class: `switch${headphones() ? ' on' : ''}`, role: 'switch', 'aria-checked': String(headphones()), 'aria-label': 'Играем в наушниках' });
    sw.addEventListener('click', () => { setHeadphones(!headphones()); intro(); });
    return h('div', { class: 'switch-row' }, sw, h('span', { class: 'switch-text' }, 'Играем в наушниках'));
  }

  // Звуковая карта: эха в кабеле нет, калибровать нечего — показываем уровень и что узнаётся
  const cable = () => app.mic?.input === 'cable';
  function cableCheck() {
    const fillBar = h('div', { class: 'sc-lvl-fill' });
    const zoneText = h('div', { class: 'sc-note' }, 'Сыграйте струну…');
    const heard = h('div', { class: 'sc-lead sc-heard' }, '—');
    fill(body,
      h('p', { class: 'sc-lead' }, 'Звук идёт по кабелю со звуковой карты — эха нет, калибровать нечего. Сыграйте открытые струны по очереди: каждая должна узнаваться, полоска — в зелёной зоне, не в красной.'),
      h('div', { class: 'sc-lvl' }, fillBar), zoneText, heard,
      h('div', { class: 'sc-actions' }, h('button', { class: 'btn btn-ghost', onclick: back }, 'Готово')));
    const ZONE = { low: ['Тихо — прибавьте громкость записи на карте или громкость гитары', 'low'], ok: ['Хорошо ✓', 'ok'], hot: ['Слишком громко — убавьте громкость записи на карте', 'hot'] };
    Promise.resolve(app.mic.start?.()).catch(() => {}).then(() => {
      if (dead) return;
      app.mic.listening?.(true);
      offs.push(app.mic.on('level', ({ rms }) => {
        const z = levelZone(rms);
        fillBar.style.width = `${Math.max(2, Math.min(100, 100 + (20 * Math.log10(Math.max(rms, 1e-6))) * 100 / 60))}%`;
        fillBar.dataset.zone = z;
        zoneText.textContent = ZONE[z][0];
      }));
      offs.push(app.mic.on('note', ({ midi }) => { heard.textContent = heardText(midi); }));
    });
  }

  function intro() {
    if (cable()) return cableCheck();
    const last = store.get().settings.aec;
    fill(body,
      h('p', { class: 'sc-lead' }, headphones()
        ? 'В наушниках микрофон слышит только гитару — проверять нечего.'
        : 'Сначала Аккордий немного поговорит и поиграет — не трогайте струны. Потом сыграйте первую струну пять раз.'),
      silent ? h('p', { class: 'sc-note' }, 'Тихий режим: звук не играет, экран показывает, что прозвучало бы.') : null,
      last ? h('p', { class: 'sc-note' }, `Прошлая проверка: ${verdictOf(last).headline}`) : null,
      phonesRow(),
      h('div', { class: 'sc-actions' },
        headphones() ? null : h('button', { class: 'btn btn-gold', onclick: run }, '▶ Начать'),
        h('button', { class: 'btn btn-ghost', onclick: back }, 'Готово')),
    );
    if (headphones()) app.akkordiy.say(L.phones);
  }

  // ---- ход проверки ----
  const live = h('div', { class: 'sc-live' });
  const status = h('div', { class: 'sc-status' });
  const bar = h('div', { class: 'sc-bar' }, h('div', { class: 'sc-fill' }));
  const plan = h('ul', { class: 'sc-plan' });
  let lastStat = { falseEvents: 0, heard: 0, erleDb: null, delayMs: null };

  function filterWords() {
    const st = readAec(app.mic);
    if (st == null || st.converged == null) return null;
    return st.converged ? 'Фильтр эха: настроился' : 'Фильтр эха: настраивается';
  }
  function paint(tracker) {
    if (tracker) lastStat = tracker.stat;
    const fw = filterWords();
    live.replaceChildren(...[h('span', {}, `Твои ноты: ${lastStat.heard} из ${TARGET}`), fw ? h('span', {}, fw) : null].filter(Boolean));
  }
  const progress = (frac) => { bar.firstChild.style.width = `${Math.round(Math.min(1, frac) * 100)}%`; };

  async function run() {
    try { await runInner(); } catch (e) {
      // что-то сломалось (микрофон, звук): не оставляем экран висеть и не даём отказу промиса уйти в никуда
      console.warn('soundcheck failed', e);
      stopListening();
      try { app.mic.listening?.(false); } catch { /* ignore */ }
      if (!dead) showResult({ erleDb: null, delayMs: null, falseEvents: 0, heard: 0 }); // «не включилось — наушники» + переключатель
    }
  }

  async function runInner() {
    const my = ++runId;
    const alive = () => !dead && my === runId;
    stopListening();
    plan.replaceChildren(...(silent
      ? ['фраза Аккордия', '«вжух» — шорох на секунду', 'оркестр восемь тактов: бас, аккорды, колокольчик, метроном', 'мелодия колокольчиком на октаву выше']
        .map((t) => h('li', {}, `Прозвучало бы: ${t}`))
      : []));
    lastStat = { falseEvents: 0, heard: 0, erleDb: null, delayMs: null };
    fill(body, status, bar, live, plan);
    paint();
    try { await app.mic.start?.(); } catch { /* проверим, что есть */ }
    if (!alive()) return;
    const ctx = app.audio.ctx;
    const synth = app.audio.synth;
    const tick = setInterval(() => paint(), 250);
    offs.push(() => clearInterval(tick));
    const r = await runSoundcheck({
      mic: app.mic, silent, alive, isSpeaking: talking,
      say: sayDone,
      whoosh: () => synth.whoosh((ctx?.currentTime ?? 0) + 0.4),
      playOrchestra: () => play(synth, orchestra((ctx?.currentTime ?? 0) + 1.6)),
      playAccompaniment: () => play(synth, accompaniment((ctx?.currentTime ?? 0) + 0.8, PLAY_SEC - 1)),
      wait: (ms) => new Promise((res) => later(res, ms)),
      now: () => performance.now() / 1000,
      ui: { status: (t) => { status.textContent = t; }, progress, paint },
    });
    stopListening();
    if (!r.aborted && alive()) finish(r.stat);
  }

  function finish(stat) {
    if (dead) return;
    const v = verdictOf(stat);
    const prev = store.get().settings.aec;
    const res = {
      // хорошо измеренную раньше задержку не затираем пустой или неудачной
      delayMs: stat.delayMs ?? prev?.delayMs ?? null, erleDb: stat.erleDb, falseEvents: stat.falseEvents, heard: stat.heard,
      ok: v.ok, at: new Date().toISOString(),
    };
    setSetting('aec', res);
    showResult(stat);
    if (!silent) app.akkordiy.say(L[v.line]);
  }

  function showResult(res) {
    const v = verdictOf(res);
    fill(body,
      h('div', { class: `sc-verdict ${v.ok ? 'ok' : 'bad'}` },
        h('span', { class: 'sc-mark' }, v.ok ? '✓' : v.kind === 'phones' || v.kind === 'nomeasure' ? '🎧' : '!'),
        h('span', { class: 'sc-headline' }, v.headline)),
      h('p', { class: 'sc-advice' }, v.advice),
      res.erleDb != null ? h('p', { class: 'sc-note' }, `Подробности: эхо подавлено на ${fmt(res.erleDb)} дБ (хорошо — от ${GOOD_ERLE_DB}), нот услышано ${res.heard} из ${TARGET}, ложных ${res.falseEvents}.`) : null,
      h('div', { class: 'sc-actions' },
        h('button', { class: 'btn btn-gold', onclick: run }, '↻ Ещё раз'),
        h('button', { class: 'btn btn-teal', onclick: back }, '✓ Готово'),
        showPhones(v) ? phonesRow() : null),
    );
  }

  // dev: ?dev=1&silent=1&screen=soundcheck&demo=good|bad|retry|partly|nomeasure — сразу экран итога (для снимков)
  if (app.dev && params.demo) {
    const d = {
      good: { delayMs: 142, erleDb: 27, falseEvents: 0, heard: 5 },
      bad: { delayMs: 238, erleDb: 6, falseEvents: 4, heard: 2 },
      retry: { delayMs: 150, erleDb: 20, falseEvents: 0, heard: 4 },
      partly: { delayMs: 150, erleDb: 12, falseEvents: 1, heard: 5 },
      nomeasure: { delayMs: null, erleDb: null, falseEvents: 0, heard: 5 },
    }[params.demo] ?? { delayMs: 142, erleDb: 27, falseEvents: 0, heard: 5 };
    showResult(d);
    return;
  }
  intro();
  if (!headphones() && !cable() && !silent) app.akkordiy.say(L.intro);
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
.sc-lvl { height: 34px; border-radius: 17px; background: rgba(255,255,255,.12); overflow: hidden; }
.sc-lvl-fill { height: 100%; width: 2%; background: #8a93b8; transition: width .1s linear; }
.sc-lvl-fill[data-zone="ok"] { background: #3ddc84; }
.sc-lvl-fill[data-zone="hot"] { background: #ff5a5a; }
.sc-heard { font-weight: 800; }
.sc-actions { display: flex; gap: 20px; flex-wrap: wrap; }
.sc-actions .btn { min-height: 84px; min-width: 220px; font-size: 30px; }
.sc-status { font-size: 36px; font-weight: 800; }
.sc-bar { height: 22px; border-radius: 11px; background: rgba(255,255,255,.15); overflow: hidden; }
.sc-fill { height: 100%; width: 0; background: linear-gradient(90deg, #3ddc84, #ffd60a); transition: width .2s; }
.sc-live { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 28px; font-size: 28px; font-weight: 700; }
.sc-plan { font-size: 24px; opacity: .85; margin: 0; padding-left: 28px; }
.sc-verdict { display: flex; align-items: center; gap: 22px; font-size: 44px; font-weight: 800; line-height: 1.15; }
.sc-advice { font-size: 30px; line-height: 1.3; margin: 0; }
.sc-mark { width: 64px; height: 64px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 40px; flex: none; }
.sc-verdict.ok .sc-mark { background: #3ddc84; color: #0b1030; }
.sc-verdict.bad .sc-mark { background: #ff5a5a; color: #fff; }
.sc-actions .switch-row { margin-left: auto; }
@media (max-height: 640px) { .sc-verdict { font-size: 32px; } .sc-advice { font-size: 24px; } .sc-mark { width: 48px; height: 48px; font-size: 28px; } .sc-panel { gap: 10px; margin-top: 4px; } .sc-note { font-size: 22px; } .sc-actions .btn { min-width: 190px; min-height: 76px; font-size: 28px; } .sc-actions { gap: 14px; } }
`;
  document.head.append(st);
}

export function registerSoundcheck() {
  registerScreen('soundcheck', { mount: soundcheckScreen, unmount() { current?.destroy(); current = null; } });
}

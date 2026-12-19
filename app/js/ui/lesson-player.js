// Плеер урока: полоска блоков, кнопки «Назад / Ещё раз / Папе», запуск шагов, звёзды и награда.
//
// КОНТРАКТ ШАГА (задачи 10–12 пишут модули `app/js/steps/<type>.js` и добавляют тип в BUILT_STEPS):
//   export async function run(stage, step, app, ui) → Promise<{score: number|null}>
//   score 0..1 — шаг оценивается (идёт в звёзды), null — не оценивается.
//
// `stage` — личный <div> шага; рисуйте только в него. При «Назад», «Ещё раз», выходе и уходе с экрана плеер
// отменяет шаг: `stage` удаляется из DOM, `ui.alive()` становится false, `ui.onCancel`-обработчики выполняются,
// а промис `run` игнорируется (его код может «доработать» до конца, но обязан ничего не делать после отмены).
//
// ui (все методы после отмены безопасны и ничего не делают):
//   ui.stage                 — тот же `stage`.
//   ui.alive()               — false после отмены; проверяйте после каждого await перед побочными эффектами.
//   ui.say(line, pose?)      — Аккордий говорит реплику ({id,text,tts?}; любой её нужно брать из контента с id) и
//                              ждёт конца озвучки. После отмены сразу резолвится без речи. В ?silent=1 ждёт ≤ 0.9 с.
//   ui.pose(name)            — поза Аккордия.
//   ui.setNext(label?)       — показывает «Дальше ▶» и ждёт нажатия. После отмены никогда не резолвится.
//   ui.idleHint()            — случайная реплика из common.idle.
//   ui.later(ms, fn)         — таймер; не сработает после отмены, сам очищается.
//   ui.onCancel(fn)          — зарегистрировать очистку (остановить звук, снять слушатели, destroy визуализаций).
//   ui.showDadTip(text)      — подсказка папе для этого шага (кнопка «👨 Папе»).
//   ui.info                  — {index, count, from, stars()}; from — шаг, с которого урок открыт; stars() — звёзды по уже полученным оценкам.
//   ui.lesson                — весь урок ({steps, …}); нужен шагам, которым важно «первый ли я в уроке» (isFirstPlay).
//   ui.layout('wide'|'normal') — 'wide': нижний ряд Аккордия сворачивается (аватар ~96 px в углу, реплика — облачко поверх сцены
//                              на время речи), сцена ≈ 1024×510 / 1280×710. После каждого шага и при отмене плеер возвращает 'normal'.
// Шаг не должен ловить собственные исключения «молча»: упавший шаг плеер пропускает (реплика stepFailed, без звёзд).
import { h, registerScreen, showScreen } from './screens.js';
import { dadGate } from './dad.js';
import { hotkeys } from './hotkeys.js';
import { shortenMute } from '../steps/mic-util.js';
import { tuneEars, needsTuning, TUNE_MAX } from '../audio/tune-ears.js';
import { closeExplain } from './explain.js';
import { bubbleLines, bubbleMode } from './bubble-pos.js';
import { starsFromScores, navigate, blockSpans, resumeFrom, stepFingerprint, visibleSteps, BLOCK_ICONS, BLOCK_NAMES } from '../core/lesson-flow.js';
import { afterTrainingRun } from './trainings-logic.js';
import { needsFuel, stepSkills } from '../core/fuel.js';
import { practiced } from '../steps/practice.js';
import { cueOf, createCue } from './action-cue.js';
import { news } from '../core/ship.js';
import { touchSession, restDue } from '../core/session.js';
import { HEROES, heroSrc, playPhrase } from '../core/heroes.js';
import { completeLesson, setCurrent, planetDone, akkordiyLevel } from '../store/progress.js';

// шаги, где микрофон слушает игру ребёнка: перед первым таким шагом урока Аккордий «настраивает уши» (просит тишины,
// «вжух» — фильтр эха учится), перед следующими — только если фильтр не сошёлся; не больше TUNE_MAX раз за урок
const EAR_STEPS = new Set(['play', 'echo', 'pulse', 'ear', 'tune', 'melt', 'song', 'rhythm', 'meteors', 'sing', 'chord', 'fingers']);
const hearsChild = (s) => EAR_STEPS.has(s.type) && !s.listenOnly && !(s.type === 'rhythm' && !s.ways.some((w) => w === 'clap' || w === 'string'));

/** Типы шагов, для которых уже есть файл в app/js/steps. Остальные показывают заглушку «ещё строится». */
export const BUILT_STEPS = ['say', 'checklist', 'mistake', 'video', 'finish', 'play', 'tune', 'ear', 'echo', 'pulse', 'quiz', 'song', 'melt', 'record', 'checkStrings', 'rhythm', 'meteors', 'sing', 'chord', 'story', 'fingers', 'press'];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadStepModule(type) {
  if (BUILT_STEPS.includes(type)) {
    try { return await import(`../steps/${type}.js`); } catch (e) {
      console.error(`Шаг «${type}» есть в BUILT_STEPS, но не загрузился`, e);
    }
  }
  return import('../steps/soon.js');
}

function makeCtl() {
  let cancelled = false;
  let fire;
  const interrupt = new Promise((r) => { fire = r; });
  const cleanups = [];
  return {
    get cancelled() { return cancelled; },
    interrupt,
    trigger(ev) { fire({ kind: 'interrupt', ev }); },
    onCancel(fn) { if (cancelled) fn(); else cleanups.push(fn); },
    cancel() {
      cancelled = true;
      for (const f of cleanups.splice(0)) { try { f(); } catch (e) { console.warn(e); } }
    },
  };
}

const LEFT = { stars: null, left: true, planetId: null, level: null };

/** Вид урока (размер Аккордия, отступы, фон) на время игры внутри другого экрана: заправка, Репетиционная. → вернуть как было. */
function borrowLook(el) {
  const body = document.body?.dataset, screen = body?.screen, bg = el.style?.backgroundImage;
  if (!body || !screen || screen === 'lesson') return () => {};
  body.screen = 'lesson'; el.classList?.add('screen-lesson');
  return () => { body.screen = screen; el.classList?.remove('screen-lesson'); if (el.style) el.style.backgroundImage = bg ?? ''; };
}

/**
 * playLesson(lessonId, {fromStep, el, file?, signal?, dev?}, app) → Promise<{stars, left, planetId, level}>.
 * `el` — контейнер экрана. `left:true` — ушли раньше конца (completeLesson не вызывался) либо во время награды.
 * `inline` — одноразовый «урок» из шагов: доигран — в ответе finished:true и scores. `guest:true` — играет папа: умения ребёнка не меняются.
 * `loadStep(type)` — подмена загрузчика шагов (для тестов).
 * `dev:true` — тестовая фикстура: после выхода из прогресса убираются done/current/xp/days этого урока.
 */
export async function playLesson(lessonId, opts, app) {
  const hooks = {};
  const snap = opts.dev ? app.progress.get() : null;
  const giveBack = opts.inline ? borrowLook(opts.el) : () => {};
  try {
    return await run(lessonId, opts, app, hooks);
  } finally {
    hooks.stop?.(); // слушатели верха снимаем при любом выходе, и при ошибке тоже
    if (!opts.signal?.aborted) giveBack(); // ушли на другой экран — у него уже свой вид
    if (document.body?.dataset) delete document.body.dataset.layout;
    document.body?.style?.removeProperty('--lp-nav-w'); document.body?.style?.removeProperty('--lp-nav-bottom');
    if (snap) {
      app.progress.update((s) => {
        const done = { ...s.done };
        if (!snap.done[lessonId]) delete done[lessonId];
        return { ...s, done, xp: snap.xp, days: snap.days, current: s.current?.lessonId === lessonId ? null : s.current };
      });
    }
  }
}

async function run(lessonId, opts, app, hooks) {
  const { el, signal } = opts;
  const lesson = opts.inline ?? await app.content.lesson(opts.file ?? lessonId); // inline — одноразовый «урок» из одного шага (экран «Мои песни»)
  const steps = opts.inline ? lesson.steps : visibleSteps(lesson.steps, app.progress.get().done); // шаг с after — когда тот урок пройден
  const n = steps.length;
  const common = app.content.common;
  const akk = app.akkordiy;
  // фон экрана — картинка планеты урока (planets.json → bg); у урока вне планет остаётся кабина по умолчанию
  const planetBg = app.content.planets?.planets?.find((p) => p.lessons.includes(opts.bgFrom ?? lessonId))?.bg;
  if (planetBg && el.style) el.style.backgroundImage = `url(${planetBg})`;
  const resume = resumeFrom(app.progress.get().current, lessonId, opts.fromStep, steps); // урок переписан → с нуля
  let state = { i: resume.i, n };
  const scores = resume.scores;
  let ctl = null;
  let dadTip = null;
  let ended = false;
  let nextShownAt = 0;
  let cue = null;

  // ---------- каркас ----------
  const spans = blockSpans(steps);
  const strip = h('div', { class: 'lp-blocks' });
  const prog = h('div', { class: 'lp-prog-fill' });
  const homeBtn = h('button', { class: 'btn btn-ghost round', 'aria-label': 'Домой', onclick: () => ctl?.trigger('exit') }, '🏠');
  const backBtn = h('button', { class: 'btn btn-ghost', onclick: () => ctl?.trigger(opts.inline ? 'exit' : 'back') }, '◀ Назад');
  // «Шаг заново» — в панели папы и клавишей R: наверху кнопок меньше, ребёнок не теряется (переиграть посреди песни — «⟲ Заново» у самой песни)
  const again = () => ctl?.trigger('again');
  const dadBtn = h('button', { class: 'btn btn-ghost', onclick: () => toggleDad() }, '👨 Папе');
  const stageBox = h('div', { class: 'lp-stage' });
  const nextBtn = h('button', { class: 'btn btn-gold btn-huge lp-next', hidden: true, 'data-main': true }, 'Дальше ▶');
  const dadPanel = h('div', { class: 'panel lp-dad', hidden: true });
  const cueSlot = h('div', { class: 'lp-cue' });
  const top = h('div', { class: 'lp-top' }, homeBtn, backBtn, cueSlot,
    h('div', { class: 'lp-mid' }, strip, h('div', { class: 'lp-prog' }, prog)), dadBtn);
  if (opts.inline) { // песня вне урока: «Назад» ведёт к списку песен, отдельной кнопки «Домой» нет
    homeBtn.hidden = true;
    backBtn.textContent = opts.backLabel ?? '◀ Песни';
  }
  el.replaceChildren(top, stageBox, nextBtn, dadPanel);

  function renderStrip(i) {
    const cur = steps[i].block;
    strip.replaceChildren(...spans.map((sp) => h('div', {
      class: `lp-block ${i > sp.last ? 'done' : sp.block === cur ? 'cur' : ''}`, title: BLOCK_NAMES[sp.block],
    }, BLOCK_ICONS[sp.block])));
    prog.style.width = `${Math.round(((i + 1) / n) * 100)}%`;
    backBtn.disabled = opts.inline ? false : i === 0;
  }

  function toggleDad(force) {
    const show = force ?? dadPanel.hidden;
    if (!show) { dadPanel.hidden = true; return; }
    const st = steps[state.i];
    dadPanel.replaceChildren(...[
      h('div', { class: 'panel-title' }, '👨 Для папы'),
      lesson.dad ? h('p', { class: 'hint' }, lesson.dad) : null,
      (dadTip ?? st.dad) ? h('p', { class: 'hint hint-step' }, h('b', {}, 'Сейчас: '), dadTip ?? st.dad) : null,
      h('button', { class: 'btn btn-teal', onclick: () => { dadPanel.hidden = true; again(); } }, '🔁 Шаг заново'),
      opts.inline && !opts.dadSkip ? null : h('button', { class: 'btn btn-gold', onclick: () => askSkip() }, '⏭ Пропустить шаг'),
      h('button', { class: 'btn btn-teal', onclick: () => { dadPanel.hidden = true; } }, '✕ Закрыть')].filter(Boolean)); // пустых мест не передаём: браузер напечатал бы «null»
    dadPanel.hidden = false;
  }

  // «⏭ Пропустить шаг»: только папа, за замком; шаг отменяется как при «Назад» (звук, микрофон, таймеры), оценка null
  function askSkip() {
    const c = ctl;
    if (!c) return;
    const back = h('div', { class: 'modal-back' });
    const close = () => back.remove();
    dadGate(back, app, () => { close(); dadPanel.hidden = true; if (ctl === c) c.trigger('skip'); }, close);
    el.append(back);
  }

  const fromStep = state.i;
  let keptBg = null; // оттаявший фон: живёт до конца урока, в другой урок не переходит
  // Реплика Аккордия в широкой раскладке стоит между группами кнопок вверху: узнаём, сколько места они занимают с краёв
  function measureNav() {
    if (!document.body?.style?.setProperty || !homeBtn.getBoundingClientRect) return;
    const vw = document.documentElement.clientWidth || 1024;
    const l = homeBtn.getBoundingClientRect(), b = backBtn.getBoundingClientRect();
    const d = dadBtn.getBoundingClientRect();
    const left = b.right > 0 ? b.right : 0, right = dadBtn.hidden || !(d.left > 0) ? 0 : vw - d.left;
    document.body.style.setProperty('--lp-nav-w', `${Math.ceil(Math.max(left, right, l.right))}px`);
    document.body.style.setProperty('--lp-nav-bottom', `${Math.ceil(Math.max(l.bottom, b.bottom, d.bottom))}px`);
  }
  // Реплика: по центру, а если там больше трёх строк и прогона нет — широкой полосой под верхним рядом (решаем по измеренной высоте)
  const bubbleEl = document.querySelector?.('#akk .bubble');
  function placeBubble() {
    if (!bubbleEl || !bubbleEl.dataset) return;
    if (el.dataset.layout !== 'wide' || bubbleEl.hidden) { delete bubbleEl.dataset.pos; return; }
    bubbleEl.dataset.pos = 'center';
    const text = bubbleEl.querySelector('.bubble-text') ?? bubbleEl;
    const lh = parseFloat(getComputedStyle(text).lineHeight) || 32;
    const lines = bubbleLines(text.offsetHeight, lh);
    bubbleEl.dataset.pos = bubbleMode({ lines, running: document.body.dataset.run === '1' });
  }
  let bubbleObs = null;
  if (bubbleEl && typeof MutationObserver === 'function') {
    bubbleObs = new MutationObserver(() => { if (!el.isConnected) { bubbleObs.disconnect(); return; } placeBubble(); });
    bubbleObs.observe(bubbleEl, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true });
  }
  const onResize = () => { measureNav(); placeBubble(); };
  globalThis.window?.addEventListener?.('resize', onResize);
  // кнопки вверху меняются между шагами (например, появляется «Папе»): пересчитываем отступы реплики
  let navObs = null;
  if (typeof ResizeObserver === 'function') {
    navObs = new ResizeObserver(() => measureNav());
    for (const b of [homeBtn, backBtn, dadBtn]) { navObs.observe(b); if (b.parentElement) navObs.observe(b.parentElement); }
  }
  // горячие клавиши: Enter — «Дальше», R — шаг заново; шаги поверх этого привязывают свои кнопки через ui.hotkeys.bind
  // Space/PageDown тоже «вперёд», когда у шага нет своей главной кнопки: урок можно пройти одной педалью. Нажатия в первые 350 мс после
  // появления «Дальше» глотаем (ребёнок или дребезг не должен перескочить шаг), но считаем обработанными.
  const forward = { el: nextBtn, run: () => { if (Date.now() - nextShownAt >= 350) nextBtn.click(); return true; } };
  const offKeys = hotkeys.bind({ main: forward, next: forward, again });
  hooks.stop = () => stopNavWatch();
  const stopNavWatch = () => { offKeys(); keptBg?.remove(); keptBg = null; globalThis.window?.removeEventListener?.('resize', onResize); navObs?.disconnect(); bubbleObs?.disconnect(); };
  function setLayout(mode) {
    const m = mode === 'wide' ? 'wide' : 'normal';
    el.dataset.layout = m;
    if (document.body?.dataset) document.body.dataset.layout = m;
    globalThis.requestAnimationFrame?.(() => { measureNav(); placeBubble(); });
  }

  function makeUi(c, stage, idx) {
    const alive = () => !c.cancelled;
    c.onCancel(() => setLayout('normal'));
    return {
      stage,
      alive,
      lesson,
      /** Привязать кнопки шага к клавишам: ui.hotkeys.bind({main, again, next, slower, faster, loop, wait, mode, metro}); снимается при конце/отмене шага. */
      hotkeys: { bind(actions) { const off = hotkeys.bind(actions); c.onCancel(off); return off; } },
      layout(mode) { if (alive()) setLayout(mode); },
      // training — id тренировки (экран «Тренировки»): шаг `_training` важнее, чтобы «Тренировка дня» из трёх шла одним уроком
      info: { index: idx, count: n, from: fromStep, stars: () => starsFromScores(scores), training: steps[idx]?._training ?? opts.training ?? null },
      showDadTip(text) { dadTip = text; dadBtn.hidden = false; },
      onCancel: (fn) => c.onCancel(fn),
      /** Отложенный вызов. Пока открыто объяснение («нажми — объясню»), сработавший вызов ждёт «Понятно» и выполняется после него. */
      later(ms, fn) {
        const run = () => { if (!alive()) return; if (app.explainPaused) { app.explainHold?.then(run); return; } fn(); };
        const t = setTimeout(run, ms); c.onCancel(() => clearTimeout(t)); return t;
      },
      /** Шаг сообщает, как встать на паузу на время объяснения и как продолжить: {pause(), resume()}. Микрофон и засчитывание общие. */
      onExplain(hooks) { app.explainHooks = hooks; c.onCancel(() => { if (app.explainHooks === hooks) app.explainHooks = null; }); },
      pose(p) { if (alive()) akk.pose(p); },
      /** Знак «что делать» (action-cue.js): listen | clap | tap | sing | guitar | null; шаг зовёт сам, если способ меняется по ходу. */
      cue(kind, o) { if (alive()) cue?.show(kind, o); },
      /** Плавно меняет фон экрана на другую картинку (оттаявшая планета). Резолвится true, если картинка загрузилась. */
      /** keep — фон остаётся до конца этого урока (следующие шаги не возвращают зимний). Резолвится, когда смена закончилась. */
      crossfadeBg(url, ms = 2200, { keep = false } = {}) {
        if (!alive()) return Promise.resolve(false);
        return new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (!alive()) return resolve(false);
            const layer = h('div', { class: 'lp-bg-fade' });
            layer.style.backgroundImage = `linear-gradient(180deg, rgba(5, 8, 30, .35), rgba(5, 8, 30, .15) 40%, rgba(5, 8, 30, .45)), url(${url})`;
            if (keptBg) keptBg.remove();
            el.prepend(layer);
            const anim = layer.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: ms, fill: 'forwards', easing: 'ease-in-out' });
            if (keep) keptBg = layer; else c.onCancel(() => layer.remove());
            if (anim?.finished) anim.finished.then(() => resolve(true), () => resolve(false)); else setTimeout(() => resolve(true), ms);
          };
          img.onerror = () => resolve(false);
          img.src = url;
        });
      },
      /** Аккордий говорит; в `?silent=1` не ждём озвучку дольше секунды. */
      async say(line, pose) {
        if (!alive() || !line) return;
        while (app.explainHold) await app.explainHold; // пока открыта карточка «нажми — объясню», урок молчит
        if (!alive()) return;
        if (pose) akk.pose(pose);
        const p = akk.say(line);
        await (app.silent ? Promise.race([p, sleep(900)]) : p);
      },
      async idleHint() { if (alive()) await this.say(pick(common.idle)); },
      setNext(label = 'Дальше ▶') {
        if (!alive()) return new Promise(() => {});
        return new Promise((resolve) => {
          nextBtn.textContent = label;
          nextBtn.hidden = false;
          nextShownAt = Date.now();
          nextBtn.classList.remove('appear'); void nextBtn.offsetWidth; nextBtn.classList.add('appear');
          nextBtn.onclick = () => { nextBtn.hidden = true; nextBtn.onclick = null; resolve(); };
          c.onCancel(() => { nextBtn.hidden = true; nextBtn.onclick = null; });
        });
      },
    };
  }

  // ---------- внешняя отмена (уход с экрана): showScreen сам остановит голос и уберёт Аккордия ----------
  signal?.addEventListener('abort', () => ctl?.trigger('exit'));
  opts.quit?.addEventListener('abort', () => ctl?.trigger('exit')); // «Другая игра» в заправке: выйти, но остаться на своём экране

  /** Занятие длится столько, сколько выбрал папа: предлагаем отдохнуть. true — на сегодня всё (урок продолжится с этого места). */
  async function offerRest() {
    const L = common.rest; if (!L) return false;
    const c = ctl = makeCtl(), stage = h('div', { class: 'lp-step' }); stageBox.replaceChildren(stage); cueSlot.replaceChildren();
    const ui = makeUi(c, stage, state.i); ui.layout('normal');
    const stop = await Promise.race([
      new Promise((r) => {
        stage.append(h('div', { class: 'lp-rest' },
          h('button', { class: 'btn btn-teal btn-huge', onclick: () => r(true) }, '🌙 На сегодня всё'),
          h('button', { class: 'btn btn-gold btn-huge', onclick: () => r(false) }, '🚀 Ещё немного')));
        ui.say(L.offer, 'celebrate');
      }),
      c.interrupt.then((x) => (x.ev === 'exit' ? 'exit' : false)),
    ]);
    if (!signal?.aborted) { app.voice.stop(); if (stop === true) await ui.say(L.bye, 'wave'); }
    c.cancel(); if (!signal?.aborted) akk.clear();
    stage.remove(); ctl = null;
    return Boolean(stop);
  }

  // ---------- основной цикл ----------
  let result = null;
  let tuneTries = opts.tuned ? 1 : 0; // «Аккордий настраивает уши» за этот урок; в заправке игры идут подряд — уши уже настроены
  while (!ended) {
    if (signal?.aborted) { result = LEFT; break; }
    const i = state.i;
    const step = steps[i];
    if (!opts.inline) app.progress.update((s) => setCurrent(s, lessonId, i, scores.slice(0, i), stepFingerprint(steps, i))); // до шага: перезагрузка вернёт сюда
    renderStrip(i);
    app.session = touchSession(app.session, Date.now());
    if (!opts.inline && !opts.dev && i > resume.i && restDue(app.session, { nowMs: Date.now(), limitMin: app.progress.get().settings?.sessionMin ?? 15, from: steps[i - 1].block, to: step.block })) {
      app.session.asked = true;
      if (await offerRest()) { result = LEFT; break; }
      if (signal?.aborted) { result = LEFT; break; }
    }
    dadTip = null;
    dadPanel.hidden = true;
    dadBtn.hidden = !(lesson.dad || step.dad);
    stageBox.replaceChildren();
    const stage = h('div', { class: 'lp-step', 'data-type': step.type });
    stageBox.append(stage);
    const c = ctl = makeCtl();
    const ui = makeUi(c, stage, i);
    cueSlot.replaceChildren();
    if (common.cueLines) { cue = createCue({ host: stageBox, slot: cueSlot, lines: common.cueLines, say: (l) => ui.say(l), later: ui.later }); ui.cue(cueOf(step)); }
    // следующие реплики качаем заранее: в первые сеансы кэш ещё догружается, и голос не должен опаздывать
    try { app.voice?.prefetch?.([steps[i + 1]?.prompt, steps[i + 2]?.prompt, steps[i + 3]?.prompt].filter((l) => l?.id)); } catch { /* ignore */ }
    c.onCancel(() => { app.explainHooks = null; closeExplain(); }); // сначала снимаем хуки: умирающий шаг не получит resume()
    scores[i] = undefined; // «Ещё раз» и «Назад» переоценивают шаг заново
    let ev = 'done';
    let crashed = false;
    try {
      // «Аккордий настраивает уши»: перед первым шагом с микрофоном — всегда, дальше — пока фильтр не сошёлся.
      // Сам пропускает наушники и выключенный микрофон; «Назад» и выход прерывают его сразу.
      let out = null;
      if (hearsChild(step) && tuneTries < TUNE_MAX && (tuneTries === 0 || needsTuning(app.mic))) {
        const tuned = tuneEars(app, { say: (l) => ui.say(l), force: tuneTries === 0, alive: ui.alive, until: c.interrupt })
          .then((r) => ({ kind: 'tuned', r }), () => ({ kind: 'tuned', r: 'skip' }));
        const r = await Promise.race([tuned, c.interrupt]);
        if (r.kind === 'interrupt') out = r;
        else if (r.r === 'tuned') tuneTries++;
      }
      if (!out) {
        const mod = await (opts.loadStep ?? loadStepModule)(step.type);
        out = await Promise.race([
          mod.run(stage, step, app, ui).then((r) => ({ kind: 'done', r }), (e) => ({ kind: 'error', e })),
          c.interrupt,
        ]);
      }
      if (out.kind === 'interrupt') ev = out.ev;
      else if (out.kind === 'error') { console.error(`Шаг ${i + 1} (${step.type}) упал`, out.e); crashed = true; }
      else {
        scores[i] = typeof out.r?.score === 'number' ? out.r.score : null;
        if (scores[i] !== null && !opts.guest) for (const id of stepSkills(step)) practiced(app, id, scores[i] >= 0.7);
      }
    } catch (e) {
      console.error('Плеер: шаг не запустился', e);
      crashed = true;
    }
    if (crashed) { // не считаем в звёзды, говорим по-доброму и идём дальше
      scores[i] = null;
      await ui.say(common.stepFailed, 'oops');
    }
    const aborted = Boolean(signal?.aborted);
    c.cancel();
    // недоигранные щипки шага (демо, образец) не должны звучать на следующем экране. «Готово»: режем только то, что стартует позже чем через 0,4 с
    // (хвосты уже звучащего дозвучат). Выход, «Назад», «Ещё раз»: жёсткая отмена и микрофон снова слышит через 0,4 с, а не через конец демо.
    try {
      const sy = app.audio?.synth, now = app.audio?.ctx?.currentTime;
      if (ev === 'done') { if (sy?.cancel && Number.isFinite(now)) sy.cancel(now + 0.4); }
      else { sy?.cancel?.(); shortenMute(app, 400); }
    } catch { /* ignore */ }
    if (!aborted) { app.voice.stop(); akk.clear(); }
    stage.remove();
    if ((ev === 'done' || ev === 'skip') && scores[i] === undefined) scores[i] = null;
    state = navigate(state, ev === 'skip' ? 'done' : ev);
    if (state.left) { result = LEFT; ended = true; }
    else if (state.finished) ended = true;
  }
  ctl = null;
  if (result) { stopNavWatch(); return result; }
  // вне урока: ни звёзд урока, ни наград, возвращаемся на экран песен; finished и scores — для тренировок (итог без песни)
  if (opts.inline) { stopNavWatch(); return { ...LEFT, finished: true, scores: scores.slice() }; }

  // ---------- конец урока ----------
  const stars = starsFromScores(scores);
  const before = app.progress.get();
  const planet = app.content.planets.planets.find((p) => p.lessons.includes(lessonId));
  const wasDone = planet ? planetDone(before, planet) : false;
  const levelBefore = akkordiyLevel(before.xp).level;
  app.progress.update((s) => completeLesson(s, lessonId, stars, app.today()));
  const after = app.progress.get();
  const levelAfter = akkordiyLevel(after.xp).level;
  const planetJustDone = Boolean(planet) && !wasDone && planetDone(after, planet);

  const fresh = app.content.ship ? news(before, after, { planets: app.content.planets, ship: app.content.ship }) : null; // что изменилось на корабле

  if (levelAfter > levelBefore || planetJustDone || fresh) {
    const c = ctl = makeCtl();
    const stage = h('div', { class: 'lp-step' });
    stageBox.replaceChildren(stage);
    backBtn.disabled = true;
    const ui = makeUi(c, stage, n - 1);
    const lines = [];
    if (levelAfter > levelBefore) {
      stage.append(h('div', { class: 'panel lp-level' }, h('div', { class: 'lp-level-big' }, '⬆️'), h('div', { class: 'lp-level-text' }, `Уровень ${levelAfter}!`)));
      lines.push(pick(common.levelUp));
    }
    if (fresh) {
      stage.append(newsCard(fresh));
      lines.push(fresh.kind === 'musician' ? common.news.musician[fresh.who] : common.news[fresh.kind]);
      c.onCancel(() => app.audio?.synth?.cancel?.());
    }
    if (planetJustDone) lines.push(pick(common.planetDone));
    renderStrip(n - 1);
    ui.pose('celebrate');
    const celebrate = (async () => {
      for (const l of lines) await ui.say(l, 'celebrate');
      if (fresh?.kind === 'musician') playPhrase(fresh.who, app.audio, { alive: ui.alive }); // музыкант здоровается музыкой
      await ui.setNext('Дальше ▶');
    })();
    const out = await Promise.race([celebrate.then(() => ({ ev: 'done' })), c.interrupt.then((x) => ({ ev: x.ev }))]);
    const aborted = Boolean(signal?.aborted);
    c.cancel();
    if (!aborted) { app.voice.stop(); akk.clear(); }
    ctl = null;
    if (out.ev === 'exit') { stopNavWatch(); return { stars, left: true, planetId: null, level: levelAfter }; }
  }
  stopNavWatch();
  return { stars, left: false, planetId: planetJustDone ? planet.id : null, level: levelAfter };
}

/** Карточка новости: музыкант вернулся, деталь починена или новая вещь в каюте. */
function newsCard(f) {
  const [src, title, sub] = f.kind === 'musician' ? [heroSrc(f.who, 'celebrate'), HEROES[f.who].name, 'снова в оркестре!']
    : f.kind === 'part' ? [null, f.part.title, `Починили! Уже ${f.done} из ${f.total}`] : [`assets/items/${f.item.id}.webp`, f.item.title, 'Новая вещь в каюте!'];
  return h('div', { class: `panel lp-news lp-news-${f.kind}` }, src ? h('img', { class: 'lp-news-pic', src, alt: '' }) : h('div', { class: 'lp-news-pic' }, '🔧'),
    h('div', {}, h('div', { class: 'lp-news-title' }, title), h('div', { class: 'lp-news-sub' }, sub)));
}

// ---------- экран «lesson» ----------
let abort = null;

async function lessonScreen(el, params, app) {
  if (params.inline) return inlineScreen(el, params, app);
  const lessonId = params.lessonId;
  const dev = app.dev && /^T\d+$/.test(lessonId ?? '');
  const file = dev ? `_${lessonId}` : lessonId;
  abort = new AbortController(); // до await: уход с экрана, пока файл грузится, должен видеть этот abort
  const mine = abort;
  try {
    await app.content.lesson(file);
  } catch (e) {
    if (mine.signal.aborted) return;
    console.warn('Урок не загрузился', e);
    app.akkordiy.pose('oops');
    el.append(h('div', { class: 'panel center-panel' },
      h('h1', {}, 'Этот полёт ещё готовится'),
      h('button', { class: 'btn btn-teal', onclick: () => showScreen('map') }, '🗺️ На карту')));
    return;
  }
  if (mine.signal.aborted) return; // экран сменился, пока грузился файл урока: не запускаем плеер на чужом экране
  // новый урок ждёт топлива: сначала знакомые игры (ui/fuel.js)
  if (!dev && app.content.planets.order.includes(lessonId) && needsFuel(app.progress.get(), lessonId, app.today())) { abort = null; return showScreen('fuel', { then: lessonId }); }
  app.akkordiy.pose('wave');
  const res = await playLesson(lessonId, { fromStep: params.step, el, file, dev, signal: mine.signal }, app);
  if (mine.signal.aborted) return; // экран уже сменился (например, уход через unmount)
  abort = null;
  if (res.left) return showScreen('home');
  if (res.planetId) return showScreen('name-planet', { planetId: res.planetId });
  return showScreen('map');
}

// Песня вне урока: тот же плеер с одним шагом; «Назад» и «Домой» ведут к списку песен, а не на главную
async function inlineScreen(el, params, app) {
  abort = new AbortController();
  const mine = abort;
  app.akkordiy.pose('guitar');
  const toTrainings = params.back === 'trainings', toAlbum = params.back === 'album';
  const ids = params.day ?? (params.training ? [params.training] : []);
  const playsBefore = Object.fromEntries(ids.map((id) => [id, app.progress.get().trainings?.[id]?.plays ?? 0]));
  const res = await playLesson(params.lessonId, { el, inline: params.inline, bgFrom: params.bgFrom, signal: abort.signal, backLabel: toTrainings ? '◀ Тренировки' : toAlbum ? '◀ Альбом' : undefined }, app);
  if (mine.signal.aborted) return;
  abort = null;
  if (toAlbum) return showScreen('album'); // свободная запись: новые записи видны сразу
  if (!toTrainings) return showScreen('songs', { song: params.inline.steps.find((st) => st.song)?.song }); // назад на карточку этой песни (у урока песенника первый шаг — название): свежий рекорд виден сразу
  // тренировки: дошли до конца — записываем то, что не записал шаг-песня, и возвращаемся к карточкам
  const out = afterTrainingRun(app, params, res, playsBefore);
  return showScreen('trainings', out);
}

export function registerLesson() {
  registerScreen('lesson', {
    mount: lessonScreen,
    unmount() { abort?.abort(); abort = null; },
  });
}

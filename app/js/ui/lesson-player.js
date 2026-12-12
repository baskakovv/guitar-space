// Плеер урока: полоска блоков, кнопки «Назад / Ещё раз / Папе», запуск шагов, звёзды и награда.
import { h, registerScreen, showScreen } from './screens.js';
import { STEP_TYPES } from '../core/lesson.js';
import { starsFromScores, navigate, clampStart, blockSpans, BLOCK_ICONS, BLOCK_NAMES } from '../core/lesson-flow.js';
import { completeLesson, setCurrent, planetDone, akkordiyLevel } from '../store/progress.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadStepModule(type) {
  if (STEP_TYPES.includes(type)) {
    try { return await import(`../steps/${type}.js`); } catch (e) {
      if (!/Failed to fetch|Importing a module script failed|error loading dynamically|404|not found/i.test(String(e?.message))) console.warn(`Шаг «${type}» не загрузился`, e);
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

/**
 * playLesson(lessonId, {fromStep, el, file?, signal?}, app) → Promise<{stars, left, planetId, level}>.
 * `el` — контейнер экрана. `left:true` — ушли раньше конца (completeLesson не вызывался).
 */
export async function playLesson(lessonId, opts, app) {
  const { el, signal } = opts;
  const lesson = await app.content.lesson(opts.file ?? lessonId);
  const steps = lesson.steps;
  const n = steps.length;
  const common = app.content.common;
  const akk = app.akkordiy;
  let state = { i: clampStart(opts.fromStep, n), n };
  const scores = [];
  let ctl = null;
  let dadTip = null;
  let ended = false;

  // ---------- каркас ----------
  const spans = blockSpans(steps);
  const strip = h('div', { class: 'lp-blocks' });
  const prog = h('div', { class: 'lp-prog-fill' });
  const homeBtn = h('button', { class: 'btn btn-ghost round', 'aria-label': 'Домой', onclick: () => ctl?.trigger('exit') }, '🏠');
  const backBtn = h('button', { class: 'btn btn-ghost', onclick: () => ctl?.trigger('back') }, '◀ Назад');
  const againBtn = h('button', { class: 'btn btn-ghost', onclick: () => ctl?.trigger('again') }, '🔁 Ещё раз');
  const dadBtn = h('button', { class: 'btn btn-ghost', onclick: () => toggleDad() }, '👨 Папе');
  const stageBox = h('div', { class: 'lp-stage' });
  const nextBtn = h('button', { class: 'btn btn-gold btn-huge lp-next', hidden: true }, 'Дальше ▶');
  const dadPanel = h('div', { class: 'panel lp-dad', hidden: true });
  const top = h('div', { class: 'lp-top' }, homeBtn, backBtn,
    h('div', { class: 'lp-mid' }, strip, h('div', { class: 'lp-prog' }, prog)), againBtn, dadBtn);
  el.replaceChildren(top, stageBox, nextBtn, dadPanel);

  function renderStrip(i) {
    const cur = steps[i].block;
    strip.replaceChildren(...spans.map((sp) => h('div', {
      class: `lp-block ${i > sp.last ? 'done' : sp.block === cur ? 'cur' : ''}`, title: BLOCK_NAMES[sp.block],
    }, BLOCK_ICONS[sp.block])));
    prog.style.width = `${Math.round(((i + 1) / n) * 100)}%`;
    backBtn.disabled = i === 0;
  }

  function toggleDad(force) {
    const show = force ?? dadPanel.hidden;
    if (!show) { dadPanel.hidden = true; return; }
    const st = steps[state.i];
    dadPanel.replaceChildren(
      h('div', { class: 'panel-title' }, '👨 Для папы'),
      lesson.dad ? h('p', { class: 'hint' }, lesson.dad) : null,
      (dadTip ?? st.dad) ? h('p', { class: 'hint hint-step' }, h('b', {}, 'Сейчас: '), dadTip ?? st.dad) : null,
      h('button', { class: 'btn btn-teal', onclick: () => { dadPanel.hidden = true; } }, '✕ Закрыть'));
    dadPanel.hidden = false;
  }

  function makeUi(c, stage, idx) {
    const alive = () => !c.cancelled;
    return {
      stage,
      alive,
      info: { index: idx, count: n, stars: () => starsFromScores(scores) },
      showDadTip(text) { dadTip = text; dadBtn.hidden = false; },
      onCancel: (fn) => c.onCancel(fn),
      later(ms, fn) { const t = setTimeout(() => { if (alive()) fn(); }, ms); c.onCancel(() => clearTimeout(t)); return t; },
      pose(p) { if (alive()) akk.pose(p); },
      /** Аккордий говорит; в `?silent=1` не ждём озвучку дольше секунды. */
      async say(line, pose) {
        if (!alive() || !line) return;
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
          nextBtn.classList.remove('appear'); void nextBtn.offsetWidth; nextBtn.classList.add('appear');
          nextBtn.onclick = () => { nextBtn.hidden = true; nextBtn.onclick = null; resolve(); };
          c.onCancel(() => { nextBtn.hidden = true; nextBtn.onclick = null; });
        });
      },
    };
  }

  // ---------- внешняя отмена (уход с экрана) ----------
  signal?.addEventListener('abort', () => ctl?.trigger('exit'));

  // ---------- основной цикл ----------
  let result = null;
  while (!ended) {
    if (signal?.aborted) { result = { stars: null, left: true, planetId: null, level: null }; break; }
    const i = state.i;
    const step = steps[i];
    app.progress.update((s) => setCurrent(s, lessonId, i)); // до шага: перезагрузка вернёт сюда
    renderStrip(i);
    dadTip = null;
    dadPanel.hidden = true;
    dadBtn.hidden = !(lesson.dad || step.dad);
    stageBox.replaceChildren();
    const stage = h('div', { class: 'lp-step', 'data-type': step.type });
    stageBox.append(stage);
    const c = ctl = makeCtl();
    const ui = makeUi(c, stage, i);
    scores[i] = undefined; // «Ещё раз» и «Назад» переоценивают шаг заново
    let ev = 'done';
    let ok = true;
    try {
      const mod = await loadStepModule(step.type);
      const out = await Promise.race([
        mod.run(stage, step, app, ui).then((r) => ({ kind: 'done', r }), (e) => ({ kind: 'error', e })),
        c.interrupt,
      ]);
      if (out.kind === 'interrupt') { ev = out.ev; ok = false; }
      else if (out.kind === 'error') {
        console.error(`Шаг ${i + 1} (${step.type}) упал`, out.e);
        scores[i] = null;
      } else scores[i] = typeof out.r?.score === 'number' ? out.r.score : null;
    } catch (e) {
      console.error('Плеер: шаг не запустился', e);
      scores[i] = null;
    }
    c.cancel();
    app.voice.stop();
    akk.clear();
    stage.remove();
    if (ok && scores[i] === undefined) scores[i] = null;
    state = navigate(state, ev);
    if (state.left) { result = { stars: null, left: true, planetId: null, level: null }; ended = true; }
    else if (state.finished) ended = true;
  }
  ctl = null;
  if (result) return result;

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

  if (levelAfter > levelBefore || planetJustDone) {
    const c = ctl = makeCtl();
    const stage = h('div', { class: 'lp-step' });
    stageBox.replaceChildren(stage);
    const ui = makeUi(c, stage, n - 1);
    const lines = [];
    if (levelAfter > levelBefore) {
      stage.append(h('div', { class: 'panel lp-level' }, h('div', { class: 'lp-level-big' }, '⬆️'), h('div', { class: 'lp-level-text' }, `Уровень ${levelAfter}!`)));
      lines.push(pick(common.levelUp));
    }
    if (planetJustDone) lines.push(pick(common.planetDone));
    renderStrip(n - 1);
    ui.pose('celebrate');
    for (const l of lines) await ui.say(l, 'celebrate');
    const out = await Promise.race([ui.setNext('Дальше ▶').then(() => 'next'), c.interrupt]);
    c.cancel();
    app.voice.stop();
    akk.clear();
    ctl = null;
    void out;
  }
  return { stars, left: false, planetId: planetJustDone ? planet.id : null, level: levelAfter };
}

// ---------- экран «lesson» ----------
let abort = null;

async function lessonScreen(el, params, app) {
  const lessonId = params.lessonId;
  const dev = app.dev && /^T\d+$/.test(lessonId ?? '');
  const file = dev ? `_${lessonId}` : lessonId;
  try {
    await app.content.lesson(file);
  } catch (e) {
    console.warn('Урок не загрузился', e);
    app.akkordiy.pose('oops');
    el.append(h('div', { class: 'panel center-panel' },
      h('h1', {}, 'Этот полёт ещё готовится'),
      h('button', { class: 'btn btn-teal', onclick: () => showScreen('map') }, '🗺️ На карту')));
    return;
  }
  abort = new AbortController();
  const mine = abort;
  app.akkordiy.pose('wave');
  const res = await playLesson(lessonId, { fromStep: params.step, el, file, signal: abort.signal }, app);
  if (mine.signal.aborted) return; // экран уже сменился (например, уход через unmount)
  abort = null;
  if (res.left) return showScreen('home');
  if (res.planetId) return showScreen('name-planet', { planetId: res.planetId });
  return showScreen('map');
}

export function registerLesson() {
  registerScreen('lesson', {
    mount: lessonScreen,
    unmount() { abort?.abort(); abort = null; },
  });
}

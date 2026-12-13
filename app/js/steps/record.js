// Шаг record: «концерт» в космический альбом. Пишем сырой микрофон (комнату: гитара плюс оркестр из колонок), оценки нет (score null),
// записанное в судью не попадает. Каждая законченная запись сразу ложится в альбом (кнопки «Сохранить» нет): «⏺ Ещё запись» и
// педаль ничего не стирают, «🗑 Эту не надо» убирает только последнюю, «Дальше ▶» — выход из шага. Пока идёт запись, Аккордий молчит (ни подсказок, ни ui.later-реплик).
// Микрофон никогда не держит урок: в каждом состоянии без сохранения есть «Пропустить».
// Карточка «нажми — объясню» во время записи СТАВИТ ЗАПИСЬ НА ПАУЗУ (MediaRecorder.pause + таймер + проигрыватель):
// иначе голос объяснения из колонок попал бы в семейную запись. Запись возобновляется через 300 мс после закрытия карточки,
// чтобы хвост голоса не записался.
import { h } from '../ui/screens.js';
import { album as sharedAlbum, isQuotaError } from '../store/album.js';
import { durationText, durationWords } from '../core/album-format.js';
import { downloadBlob, extFor } from '../ui/download.js';
import { createPlayback } from '../ui/playback.js';
import { pickMime, createRecTimer } from './record-logic.js';
import { ensureMic, holdMute, releaseMute } from './mic-util.js';

const RESUME_DELAY_MS = 300;
const safe = (fn) => { try { fn(); } catch (e) { console.warn('record', e); } };

/**
 * Поток микрофона: mic.stream (undefined у старого mic.js считаем null). В dev с ?devStream=1 — искусственный поток для проверок
 * (только при app.dev); release() его глушит.
 */
export function getStream(app) {
  const s = app.mic?.stream ?? null;
  if (s) return { stream: s, release() {} };
  if (app.dev && typeof location !== 'undefined' && /[?&]devStream=1/.test(location.search)) {
    const ctx = app.audio.ctx, dest = ctx.createMediaStreamDestination();
    const osc = ctx.createOscillator(), g = ctx.createGain();
    g.gain.value = 0.05; osc.frequency.value = 220; osc.connect(g); g.connect(dest); osc.start();
    return { stream: dest.stream, release() { safe(() => osc.stop()); safe(() => osc.disconnect()); dest.stream.getTracks().forEach((t) => t.stop()); } };
  }
  return { stream: null, release() {} };
}

export async function run(stage, step, app, ui) {
  const common = app.content.common, L = common.record;
  const album = app.album ?? sharedAlbum;
  const seconds = step.seconds > 0 ? step.seconds : 30;
  ui.layout('normal');
  ui.pose('guitar');
  ui.showDadTip(step.dad ?? 'Запись для «Космического альбома»: приложение пишет микрофон, оценки нет.');
  ensureMic(app);

  const box = h('div', { class: 'rec' });
  stage.append(box);
  const src = getStream(app);
  const stream = src.stream;
  if (!stream || typeof MediaRecorder === 'undefined') {
    src.release();
    box.append(h('div', { class: 'rec-card' }, h('div', { class: 'rec-ico' }, '🎙'), h('div', { class: 'rec-msg' }, L.nomic.text)));
    await ui.say(L.nomic, 'think');
    await ui.setNext();
    return { score: null };
  }

  const mime = pickMime((m) => MediaRecorder.isTypeSupported?.(m));
  const timer = createRecTimer({ seconds });
  const minSec = Math.min(2, seconds);
  let recorder = null, chunks = [], blob = null, tickIv = 0, dead = false, discard = false, countToken = 0, resumeTimer = 0, stopWd = 0, reviewed = false;
  let skipped = false, finishRun = () => {};
  let mode = 'idle'; // idle | count | rec | saving | review | fail
  const savedIds = []; // что этот шаг положил в альбом (и не убрал)
  let nextEl = null, nextCand = null; // «Дальше ▶» на экране: его жмёт педаль (Пробел/PageDown, Enter)
  const lessonId = ui.lesson?.id ?? '';
  const finished = new Promise((r) => { finishRun = r; });
  // Микрофон глух, пока звучит прослушивание. Удержание одно, идемпотентное: снимаем при паузе, конце, stop() проигрывателя и в cleanup,
  // иначе после «Пропустить» посреди прослушивания микрофон остался бы глухим для всех следующих шагов.
  let held = false;
  const hold = () => { if (!held) { held = true; holdMute(app); } };
  const release = () => { if (held) { held = false; releaseMute(app, 600); } };
  const player = createPlayback(app, {
    onplay: () => { hold(); paintPlay(); },
    onpause: () => { release(); paintPlay(); },
    onend: () => { release(); paintPlay(); },
    onstop: release,
  });
  let paintPlay = () => {};

  const btn = (label, cls, fn, extra = {}) => h('button', { class: `btn ${cls} rec-btn`, onclick: fn, ...extra }, label);
  const skipBtn = () => btn('Пропустить', 'btn-ghost rec-skip', () => { skipped = true; cleanup(); finishRun(); });
  /** Выход из шага: если от шага что-то лежит в альбоме — «Дальше ▶», иначе «Пропустить». */
  const exitBtn = () => (savedIds.length ? (nextCand = btn('Дальше ▶', 'btn-gold rec-big', () => finishRun())) : skipBtn());
  const stopRecorder = () => { discard = true; if (recorder && recorder.state !== 'inactive') safe(() => recorder.stop()); };
  function cleanup() {
    dead = true; clearInterval(tickIv); clearTimeout(resumeTimer); clearTimeout(stopWd);
    player.stop(); release(); stopRecorder(); src.release();
  }
  ui.onCancel(cleanup);
  // педаль: во время записи и сохранения R/PageUp ничего не делает (не перезапустить шаг посреди записи); после записи —
  // «⏺ Ещё запись» (прошлая уже в альбоме). Пробел/PageDown и Enter — «Дальше ▶», когда он на экране
  const pressNext = () => { if (!nextEl) return false; nextEl.click(); return true; };
  ui.hotkeys?.bind({
    again: () => {
      if (mode === 'rec' || mode === 'saving' || recorder?.state === 'recording' || recorder?.state === 'paused') return true;
      if (mode === 'review') { more(); return true; }
      return false;
    },
    main: pressNext,
    next: pressNext,
  });
  // карточка объяснения: запись, таймер и проигрыватель встают на паузу; возобновление чуть позже, чтобы хвост голоса не записался
  ui.onExplain({
    pause() {
      clearTimeout(resumeTimer);
      timer.pause();
      safe(() => { if (recorder?.state === 'recording') recorder.pause(); });
      safe(() => player.pause());
    },
    resume() {
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        if (dead) return;
        timer.resume();
        safe(() => { if (recorder?.state === 'paused') recorder.resume(); });
      }, RESUME_DELAY_MS);
    },
  });

  const render = (...kids) => { // аргументы уже вычислены: exitBtn() положил «Дальше ▶» в nextCand, если он есть на этом экране
    nextEl = nextCand; nextCand = null;
    box.replaceChildren(h('div', { class: 'rec-panel' }, h('div', { class: 'rec-title' }, step.title), ...kids));
  };

  function idle(enabled = true) {
    mode = 'idle';
    chunks = []; blob = null;
    render(h('div', { class: 'rec-sub' }, `Запись: ${durationWords(seconds)}`),
      btn('⏺ Запись', 'btn-red rec-big', () => countdown(), enabled ? {} : { disabled: true }), exitBtn());
  }

  async function countdown() {
    const my = ++countToken;
    mode = 'count';
    app.voice?.stop?.(); app.akkordiy?.clear?.(); // дальше Аккордий молчит: его голос не должен попасть в запись
    for (let n = 3; n >= 1; n--) {
      render(h('div', { class: 'rec-count' }, String(n)), btn('Не надо', 'btn-ghost rec-skip', () => { countToken++; timer.reset(); idle(); }));
      await new Promise((r) => ui.later(1000, r));
      if (!ui.alive() || dead || my !== countToken) return;
    }
    startRecording();
  }

  function startRecording() {
    try { recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); } catch (e) { console.warn('MediaRecorder', e); return failed(); }
    discard = false; reviewed = false; mode = 'rec';
    const rec = recorder;
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    rec.onstop = () => { if (rec !== recorder) return; clearTimeout(stopWd); if (!discard && !dead) review(); }; // запоздалый onstop прежнего рекордера игнорируем
    rec.onerror = () => { if (!dead && rec === recorder) failed(); };
    const time = h('div', { class: 'rec-time' }), dot = h('div', { class: 'rec-dot' }, '● идёт запись');
    const paint = () => { time.textContent = `${durationText(timer.elapsedSec())} / ${durationText(seconds)}`; };
    paint();
    render(dot, time, btn('⏹ Стоп', 'btn-gold rec-big', () => stop()));
    rec.start(250);
    let last = performance.now();
    tickIv = setInterval(() => {
      const now = performance.now(); timer.tick(now - last); last = now;
      paint();
      if (timer.done()) stop();
    }, 200);
  }
  const STOP_WATCHDOG_MS = step.stopWatchdogMs ?? 3000; // шаг может задать меньше (тесты)
  function stop() {
    clearInterval(tickIv);
    const rec = recorder;
    if (rec && rec.state !== 'inactive') rec.stop();
    // у части Android MediaRecorder.onstop не приходит: через 3 с идём дальше сами, а не остаёмся на экране записи
    clearTimeout(stopWd);
    stopWd = setTimeout(() => { if (!dead && !discard && !reviewed && recorder === rec) review(); }, STOP_WATCHDOG_MS);
  }

  function review() {
    if (reviewed) return; // onstop и сторожок не должны открыть прослушивание дважды
    reviewed = true;
    if (timer.elapsedSec() < minSec || !chunks.length) { timer.reset(); ui.say(L.again, 'think'); idle(); return; }
    blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' });
    player.load(blob);
    save(); // сразу в альбом: «⏺ Ещё запись», «🔁 Ещё раз» и педаль её уже не сотрут
  }
  /** Запись в альбоме: послушать, записать ещё (прошлая остаётся), убрать эту, дальше. */
  function afterSave(first) {
    mode = 'review';
    const play = h('button', { class: 'btn btn-teal rec-btn', onclick: () => { if (player.paused) player.play().catch(() => {}); else player.pause(); } }, '▶ Послушать');
    paintPlay = () => { play.textContent = player.paused ? '▶ Послушать' : '⏸ Пауза'; };
    render(h('div', { class: 'rec-msg' }, `📼 В альбоме ✓ · ${durationText(timer.elapsedSec())}`),
      h('div', { class: 'rec-row' }, play, btn('⏺ Ещё запись', 'btn-red', () => more()), btn('🗑 Эту не надо', 'btn-ghost', () => drop())), exitBtn());
    if (first) ui.say(L.saved, 'celebrate');
  }
  function more() { player.stop(); timer.reset(); countdown(); }
  async function drop() {
    const id = savedIds[savedIds.length - 1];
    player.stop();
    mode = 'saving';
    render(h('div', { class: 'rec-msg' }, 'Убираю…'));
    try { await album.remove(id); } catch (e) {
      console.warn('record: не удалилась', e);
      if (!dead) { afterSave(false); ui.say(common.album?.delfail ?? L.fail, 'think'); }
      return;
    }
    savedIds.pop();
    if (dead) return;
    timer.reset();
    if (common.album?.deleted) ui.say(common.album.deleted, 'think');
    idle();
  }
  function again() { player.stop(); timer.reset(); ui.say(L.again, 'guitar'); idle(); }
  function failed() {
    mode = 'fail';
    discard = true; clearInterval(tickIv); stopRecorder();
    render(h('div', { class: 'rec-msg' }, 'Запись не вышла'), btn('Ещё раз', 'btn-gold', () => again()), exitBtn());
    ui.say(L.fail, 'think');
  }

  let saving = false;
  async function save() {
    if (saving) return; // сторожок и запоздалый onstop не сохраняют дважды; повтор после ошибки — тоже один
    saving = true; mode = 'saving';
    render(h('div', { class: 'rec-msg' }, 'Сохраняю…'));
    const meta = { blob, title: step.title, lessonId, dateISO: app.today(), seconds: Math.max(1, timer.elapsedSec()) };
    let id;
    try {
      id = await album.add(meta);
    } catch (e) {
      saving = false;
      if (dead) return;
      mode = 'fail';
      const quota = isQuotaError(e);
      render(h('div', { class: 'rec-msg' }, quota ? 'В альбоме не хватает места' : 'Не удалось сохранить'),
        h('div', { class: 'rec-row' }, btn('⬇ Скачать', 'btn-teal', () => safe(() => downloadBlob(blob, `akkordiy-${step.title}.${extFor(blob.type)}`))), btn('Сохранить', 'btn-gold', () => save())), exitBtn());
      ui.say(quota ? L.quota : L.fail, 'think');
      return;
    }
    saving = false;
    savedIds.push(id); // даже если шаг уже закрыли — запись в альбоме
    if (dead) return;
    afterSave(savedIds.length === 1);
  }

  idle(false); // кнопка видна сразу, но нажимается, когда Аккордий договорил подсказку
  await ui.say(step.prompt);
  if (!ui.alive()) return { score: null };
  idle(true);
  ui.say(L.start, 'guitar');
  await finished; // «Дальше ▶» или «Пропустить» шага — второго «Дальше» урока не нужно
  cleanup();
  return { score: null };
}

// Шаг record: «концерт» в космический альбом. Пишем сырой микрофон (комнату: гитара плюс оркестр из колонок), оценки нет (score null),
// записанное в судью не попадает. Пока идёт запись, Аккордий молчит (ни подсказок, ни ui.later-реплик).
// Карточка «нажми — объясню» во время записи СТАВИТ ЗАПИСЬ НА ПАУЗУ (MediaRecorder.pause + таймер): иначе голос объяснения
// из колонок попал бы в семейную запись, а время ушло бы впустую. После «Понятно» запись продолжается с того же места.
import { h } from '../ui/screens.js';
import { album, isQuotaError } from '../store/album.js';
import { durationText } from '../core/album-format.js';
import { downloadBlob, extFor } from '../ui/download.js';
import { pickMime, createRecTimer } from './record-logic.js';
import { ensureMic } from './mic-util.js';

/** Поток микрофона: mic.stream (undefined у старого mic.js считаем null). В dev с ?devStream=1 — искусственный поток для проверок. */
export function getStream(app) {
  const s = app.mic?.stream ?? null;
  if (s) return s;
  if (app.dev && typeof location !== 'undefined' && /[?&]devStream=1/.test(location.search)) {
    const ctx = app.audio.ctx, dest = ctx.createMediaStreamDestination();
    const osc = ctx.createOscillator(), g = ctx.createGain();
    g.gain.value = 0.05; osc.frequency.value = 220; osc.connect(g); g.connect(dest); osc.start();
    return dest.stream;
  }
  return null;
}

export async function run(stage, step, app, ui) {
  const common = app.content.common, L = common.record;
  ui.layout('normal');
  ui.pose('guitar');
  ui.showDadTip(step.dad ?? 'Запись для «Космического альбома»: приложение пишет микрофон, оценки нет.');
  ensureMic(app);

  const box = h('div', { class: 'rec' });
  stage.append(box);
  const stream = getStream(app);
  if (!stream || typeof MediaRecorder === 'undefined') {
    box.append(h('div', { class: 'rec-card' }, h('div', { class: 'rec-ico' }, '🎙'), h('div', { class: 'rec-msg' }, 'Запись не получится: микрофон выключен')));
    await ui.say(L.nomic, 'think');
    await ui.setNext();
    return { score: null };
  }

  const mime = pickMime((m) => MediaRecorder.isTypeSupported?.(m));
  const timer = createRecTimer({ seconds: step.seconds });
  let recorder = null, chunks = [], phase = 'idle', blob = null, url = null, player = null, tickIv = 0, dead = false, discard = false;
  const lessonId = ui.lesson?.id ?? '';

  const btn = (label, cls, fn) => h('button', { class: `btn ${cls} rec-btn`, onclick: fn }, label);
  const cleanup = () => {
    dead = true; clearInterval(tickIv);
    player?.pause(); if (url) URL.revokeObjectURL(url);
    if (recorder && recorder.state !== 'inactive') { discard = true; try { recorder.stop(); } catch { /* ignore */ } }
  };
  ui.onCancel(cleanup);
  // карточка объяснения: запись и таймер встают на паузу (ui.later и так откладывает отсчёт)
  ui.onExplain({
    pause() { timer.pause(); if (recorder?.state === 'recording') recorder.pause(); },
    resume() { timer.resume(); if (recorder?.state === 'paused') recorder.resume(); },
  });

  const render = (...kids) => { box.replaceChildren(h('div', { class: 'rec-panel' }, h('div', { class: 'rec-title' }, step.title), ...kids)); };

  function idle() {
    phase = 'idle'; chunks = []; blob = null;
    render(h('div', { class: 'rec-sub' }, `Запись до ${durationText(step.seconds)}`),
      btn('⏺ Запись', 'btn-red rec-big', () => countdown()));
  }

  async function countdown() {
    phase = 'count';
    app.voice?.stop?.(); app.akkordiy?.clear?.(); // дальше Аккордий молчит: его голос не должен попасть в запись
    for (let n = 3; n >= 1; n--) {
      render(h('div', { class: 'rec-count' }, String(n)));
      await new Promise((r) => ui.later(1000, r));
      if (!ui.alive() || dead) return;
    }
    startRecording();
  }

  function startRecording() {
    phase = 'rec';
    try { recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); } catch (e) { console.warn('MediaRecorder', e); return failed(); }
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    recorder.onstop = () => { if (!discard && !dead) review(); };
    recorder.onerror = () => { if (!dead) failed(); };
    const time = h('div', { class: 'rec-time' }), dot = h('div', { class: 'rec-dot' }, '● идёт запись');
    const paint = () => { time.textContent = `${durationText(timer.elapsedSec())} / ${durationText(step.seconds)}`; };
    paint();
    render(dot, time, btn('⏹ Стоп', 'btn-gold rec-big', () => stop()));
    recorder.start(250);
    let last = performance.now();
    tickIv = setInterval(() => {
      const now = performance.now(); timer.tick(now - last); last = now;
      paint();
      if (timer.done()) stop();
    }, 200);
  }
  function stop() {
    clearInterval(tickIv);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  async function review() {
    if (timer.elapsedSec() < 2 || !chunks.length) { timer.reset(); return tooShort(); }
    phase = 'review';
    blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' });
    url = URL.createObjectURL(blob);
    player = new Audio(url);
    player.muted = Boolean(app.silent); // ?silent=1: слышно ничего не должно быть
    const play = h('button', { class: 'btn btn-teal rec-btn', onclick: () => { if (player.paused) player.play().catch(() => {}); else player.pause(); } }, '▶ Послушать');
    player.onplay = () => { play.textContent = '⏸ Пауза'; };
    player.onpause = player.onended = () => { play.textContent = '▶ Послушать'; };
    render(h('div', { class: 'rec-sub' }, `Записано: ${durationText(timer.elapsedSec())}`), h('div', { class: 'rec-row' }, play,
      btn('Сохранить в альбом', 'btn-gold', () => save()), btn('Ещё раз', 'btn-ghost', () => again())));
    ui.say(L.review, 'celebrate');
  }
  function again() { player?.pause(); if (url) URL.revokeObjectURL(url); url = null; resetTimer(); ui.say(L.again, 'guitar'); idle(); }
  function tooShort() { resetTimer(); ui.say(L.again, 'think'); idle(); }
  function resetTimer() { timer.reset(); }
  function failed() { phase = 'fail'; render(h('div', { class: 'rec-msg' }, 'Запись не вышла'), btn('Ещё раз', 'btn-gold', () => again())); ui.say(L.fail, 'think'); }

  async function save() {
    phase = 'saving';
    const meta = { blob, title: step.title, lessonId, dateISO: app.today(), seconds: Math.max(1, timer.elapsedSec()) };
    try {
      await album.add(meta);
    } catch (e) {
      if (dead) return;
      const quota = isQuotaError(e);
      render(h('div', { class: 'rec-msg' }, quota ? 'В альбоме не хватает места' : 'Не удалось сохранить'),
        h('div', { class: 'rec-row' }, btn('⬇ Скачать', 'btn-teal', () => downloadBlob(blob, `akkordiy-${step.title}.${extFor(blob.type)}`)), btn('Ещё раз', 'btn-ghost', () => save())));
      ui.say(quota ? L.quota : L.fail, 'think');
      return;
    }
    if (dead) return;
    phase = 'saved';
    render(h('div', { class: 'rec-ico' }, '📼'), h('div', { class: 'rec-msg' }, 'Записано в альбом ✓'));
    done(); // Дальше
  }

  let done = () => {};
  const finished = new Promise((r) => { done = r; });
  await ui.say(step.prompt);
  if (!ui.alive()) return { score: null };
  ui.say(L.start, 'guitar');
  idle();
  await finished;
  if (!ui.alive()) return { score: null };
  await ui.say(L.saved, 'celebrate');
  await ui.setNext();
  return { score: null };
}

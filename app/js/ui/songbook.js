// Папин песенник: файлы Guitar Pro / MIDI → песни для Фёдора. Очередь новых файлов (входящие «Поделиться» и
// «➕ Добавить из файла»), карточка правки (дорожка, кусок, тональность, подыгрывание, послушать), библиотека.
import { h, registerScreen, showScreen } from './screens.js';
import { dadGate, confirmDialog, download } from './dad.js';
import { loadAlphaTab } from '../songbook/alphatab.js';
import { readGuitarPro } from '../songbook/gp-read.js';
import { readMidi } from '../songbook/midi-read.js';
import { playOrder, sections } from '../songbook/form.js';
import { buildSong, reportText } from '../songbook/arrange.js';
import { listInbox, readInbox, dropInbox } from '../songbook/inbox.js';
import { previewSong } from '../songbook/preview.js';
import { songbook } from '../store/songbook.js';
import { knownNotes } from '../store/progress.js';
import { bytesHash } from '../core/hash.js';
import { filterRows, sortRows, importTitle, rangeLabel, mergeSaved } from './songbook-logic.js';

const ACCEPT = '.gp,.gp3,.gp4,.gp5,.gpx,.mid,.midi,.xml,.musicxml,.mxl';
const SONG_FILE = /\.(gp[345x]?|mid|midi|xml|musicxml|mxl)$/i;

/** Знакомые Фёдору ноты: открытые струны плюс teachesNotes пройденных уроков. */
export async function loadKnown(app) {
  const st = app.progress.get();
  const lessons = {};
  await Promise.all(Object.keys(st.done ?? {}).map((id) => app.content.lesson(id).then((l) => { lessons[id] = l; }, () => {})));
  return knownNotes(st, lessons);
}

async function parseBytes(bytes, name) {
  if (/\.midi?$/i.test(name)) return readMidi(bytes, name);
  return readGuitarPro(bytes, await loadAlphaTab());
}

// Один звук на экран: новый «▶» глушит прежний.
let stopSound = null;
const stopAll = () => { const s = stopSound; stopSound = null; s?.(); };

function stepper(label, get, set, min, max) {
  const val = h('div', { class: 'sb-step-val' });
  const paint = () => { val.textContent = String(get() + 1); };
  const bump = (d) => { const v = Math.min(max(), Math.max(min(), get() + d)); if (v !== get()) set(v); };
  paint();
  return {
    el: h('div', { class: 'sb-step' }, h('span', { class: 'sb-step-label' }, label),
      h('button', { class: 'btn btn-teal round', 'aria-label': `${label}: меньше`, onclick: () => bump(-1) }, '−'), val,
      h('button', { class: 'btn btn-teal round', 'aria-label': `${label}: больше`, onclick: () => bump(1) }, '+')),
    paint,
  };
}

/**
 * Карточка файла: model — нейтральная модель, opts — {track, range, shift, extras} (для правки — из записи).
 * onDone(text|null) — карточка закрыта (сохранено или пропущено).
 */
function songCard({ app, model, fileName, fileHash, opts = {}, editingId = null, inboxKey = null, known, onDone }) {
  const sb = songbook();
  const order = playOrder(model.masterBars);
  const secs = sections(model, order);
  const title = importTitle({ title: model.title, fileName });
  let cur = { ...opts };
  let built = null;
  let tok = 0;

  const err = h('div', { class: 'msg bad', role: 'status' });
  const report = h('div', { class: 'sb-report' });
  const trackSel = h('select', { class: 'sb-select', 'aria-label': 'Дорожка мелодии' });
  model.tracks.forEach((t, i) => { if (!t.drums && t.notes.length) trackSel.append(h('option', { value: String(i) }, `${i + 1}. ${t.name || 'Дорожка'} · ${t.notes.length} нот`)); });
  trackSel.addEventListener('change', () => { cur = { track: Number(trackSel.value) }; rebuild(); }); // кусок, тональность, подыгрывание — заново
  const secSel = secs.length ? h('select', { class: 'sb-select', 'aria-label': 'Часть песни' },
    h('option', { value: '' }, 'Кусок вручную'),
    secs.map((s, k) => h('option', { value: String(k) }, `${s.name} (${rangeLabel([s.from, s.to])})`))) : null;
  secSel?.addEventListener('change', () => { if (secSel.value === '') return; const s = secs[Number(secSel.value)]; cur = { ...cur, range: [s.from, s.to] }; rebuild(); });
  const fromStep = stepper('с такта', () => cur.range?.[0] ?? 0, (v) => { cur = { ...cur, range: [v, cur.range[1]] }; rebuild(); }, () => 0, () => cur.range?.[1] ?? 0);
  const toStep = stepper('по такт', () => cur.range?.[1] ?? 0, (v) => { cur = { ...cur, range: [cur.range[0], v] }; rebuild(); }, () => cur.range?.[0] ?? 0, () => order.length - 1);
  const shiftVal = h('div', { class: 'sb-step-val' });
  const bumpShift = (d) => { cur = { ...cur, shift: (cur.shift ?? 0) + d }; rebuild(); };
  const shiftRow = h('div', { class: 'sb-step' }, h('span', { class: 'sb-step-label' }, 'тональность'),
    h('button', { class: 'btn btn-teal round', 'aria-label': 'Тональность ниже', onclick: () => bumpShift(-1) }, '−'), shiftVal,
    h('button', { class: 'btn btn-teal round', 'aria-label': 'Тональность выше', onclick: () => bumpShift(1) }, '+'));
  const extrasBox = h('div', { class: 'sb-extras' });

  const playBtn = (level, label) => {
    const b = h('button', { class: 'btn btn-teal sb-play' }, label);
    b.addEventListener('click', () => {
      if (b.dataset.on) { stopAll(); return; }
      stopAll();
      if (!built) return;
      b.dataset.on = '1'; b.textContent = '⏹ Стоп';
      const reset = () => { delete b.dataset.on; b.textContent = label; };
      const p = previewSong(app, built.song, level, { onEnd: () => { if (stopSound === stop) stopSound = null; reset(); } });
      const stop = () => { p.stop(); reset(); };
      stopSound = stop;
    });
    return b;
  };
  const playY = playBtn('yellow', '▶ 🟡 мелодия');
  const playG = playBtn('green', '▶ 🟢 ритм');
  const saveBtn = h('button', { class: 'btn btn-gold', onclick: () => save(false) }, '💾 Сохранить');
  const shelfBtn = h('button', { class: 'btn btn-gold', onclick: () => save(true) }, '🎈 Сохранить и на полку');
  const skipBtn = h('button', { class: 'btn btn-ghost', onclick: skip }, editingId ? 'Отмена' : 'Пропустить');
  const card = h('div', { class: 'panel sb-card' },
    h('div', { class: 'sb-title' }, title), h('div', { class: 'hint sb-src' }, fileName),
    h('label', { class: 'sb-field' }, h('span', {}, 'Мелодия'), trackSel),
    secSel ? h('label', { class: 'sb-field' }, h('span', {}, 'Часть'), secSel) : null,
    h('div', { class: 'sb-steps' }, fromStep.el, toStep.el, shiftRow),
    extrasBox, report, err,
    h('div', { class: 'sb-btns' }, playY, playG),
    h('div', { class: 'sb-btns' }, saveBtn, shelfBtn, skipBtn));

  const setEnabled = (on) => { for (const b of [playY, playG, saveBtn, shelfBtn]) b.disabled = !on; };
  function paint() {
    trackSel.value = String(cur.track);
    fromStep.paint(); toStep.paint();
    shiftVal.textContent = cur.shift > 0 ? `+${cur.shift}` : String(cur.shift ?? 0);
    const others = model.tracks.map((t, i) => ({ t, i })).filter(({ t, i }) => !t.drums && t.notes.length && i !== cur.track);
    extrasBox.replaceChildren(...(others.length ? [h('div', { class: 'sb-step-label' }, 'Подыгрывают:')] : []), ...others.map(({ t, i }) => {
      const box = h('input', { type: 'checkbox' });
      box.checked = cur.extras?.includes(i) ?? false;
      box.addEventListener('change', () => { const set = new Set(cur.extras ?? []); if (box.checked) set.add(i); else set.delete(i); cur = { ...cur, extras: [...set].sort((a, b) => a - b) }; rebuild(); });
      return h('label', { class: 'sb-check' }, box, h('span', {}, `${i + 1}. ${t.name || 'Дорожка'}`));
    }));
    report.textContent = built ? `${rangeLabel(cur.range)} · ${reportText(built.report)}` : '';
  }
  async function rebuild() {
    stopAll();
    const my = ++tok;
    try {
      const res = await buildSong(model, { fileName, fileHash, known, dateISO: app.today(), ...cur });
      if (my !== tok) return;
      res.song.title = title;
      built = res;
      cur = { ...res.song.settings };
      err.textContent = '';
      setEnabled(true);
    } catch (e) {
      if (my !== tok) return;
      built = null;
      err.textContent = e.message || 'Не получилось собрать песню';
      setEnabled(false);
    }
    paint();
  }
  async function save(shelf) {
    if (!built) return;
    stopAll();
    const { song } = built;
    try {
      const old = (await sb.get(song.id)) ?? (editingId ? await sb.get(editingId) : null);
      await sb.put({ ...mergeSaved(song, old, { shelf }), model, fileHash });
      if (editingId && editingId !== song.id) await sb.remove(editingId); // другой кусок или дорожка — это новая песня
      if (inboxKey) await dropInbox(inboxKey);
      card.remove();
      onDone(`Сохранено: «${song.title}»${shelf || old?.onShelf ? ' · на полке 🎈' : ''}`);
    } catch (e) {
      err.textContent = e.quota ? 'На планшете не хватает места для песенника' : (e.message || 'Не сохранилось');
    }
  }
  async function skip() {
    stopAll();
    if (inboxKey) await dropInbox(inboxKey).catch(() => {});
    card.remove();
    onDone(null);
  }
  rebuild();
  return { el: card, save: () => save(false), ready: () => Boolean(built) };
}

/** Непонятный или битый файл: строка и «Убрать». */
function badCard(name, why, inboxKey, onDone) {
  const card = h('div', { class: 'panel sb-card sb-bad' },
    h('div', { class: 'sb-title' }, name), h('div', { class: 'msg bad' }, why),
    h('button', { class: 'btn btn-ghost', onclick: async () => { if (inboxKey) await dropInbox(inboxKey).catch(() => {}); card.remove(); onDone(null); } }, 'Убрать'));
  return { el: card, save: async () => {}, ready: () => false };
}

function screen(el, params, app) {
  const sb = songbook();
  const msg = h('div', { class: 'msg', role: 'status' });
  const say = (t, bad = false) => { msg.textContent = t; msg.classList.toggle('bad', bad); };
  let cards = [];
  let knownP = null;
  const known = () => (knownP ??= loadKnown(app));
  const queue = h('div', { class: 'sb-queue' });
  const saveAll = h('button', { class: 'btn btn-gold', hidden: true, onclick: async () => { for (const c of [...cards]) if (c.ready()) await c.save(); } }, '💾 Сохранить все');
  const queueEmpty = h('p', { class: 'hint' }, 'Новых файлов нет. Поделитесь файлом Guitar Pro или MIDI из «Файлов» или браузера → «Аккордий», или добавьте его здесь.');
  const paintQueue = () => { queueEmpty.hidden = cards.length > 0; saveAll.hidden = cards.filter((c) => c.ready()).length < 2; };
  const closed = (c) => (text) => { cards = cards.filter((x) => x !== c.card); if (text) say(text); paintQueue(); refreshLib(); };

  async function addFile({ name, bytes, inboxKey = null }) {
    const holder = { card: null };
    const done = closed(holder);
    if (!SONG_FILE.test(name)) { holder.card = badCard(name, 'Это не Guitar Pro и не MIDI', inboxKey, done); }
    else {
      try {
        const model = await parseBytes(bytes, name);
        holder.card = songCard({ app, model, fileName: name, fileHash: await bytesHash(bytes), inboxKey, known: await known(), onDone: done });
      } catch (e) {
        holder.card = badCard(name, e.message || 'Не получилось прочитать файл', inboxKey, done);
      }
    }
    cards.push(holder.card);
    queue.append(holder.card.el);
    paintQueue();
    setTimeout(paintQueue, 300); // карточка собирается асинхронно: «Сохранить все» появится, когда готовы две
  }
  async function loadInbox() {
    let items = [];
    try { items = await listInbox(); } catch (e) { console.warn('inbox', e); }
    for (const it of items) {
      if (!it.ok) { await addFile({ name: it.name, bytes: null, inboxKey: it.key }); continue; }
      try { await addFile({ name: it.name, bytes: await readInbox(it.key), inboxKey: it.key }); } catch (e) { console.warn('inbox', e); }
    }
  }
  async function edit(id) {
    const rec = await sb.get(id);
    if (!rec?.model) { say('У этой песни нет исходного файла для правки', true); return; }
    const holder = { card: null };
    holder.card = songCard({ app, model: rec.model, fileName: rec.source ?? '', fileHash: rec.fileHash ?? '', opts: rec.settings ?? {}, editingId: id, known: await known(), onDone: closed(holder) });
    cards.push(holder.card);
    queue.prepend(holder.card.el);
    paintQueue();
    holder.card.el.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  const fileInput = h('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
  fileInput.addEventListener('change', async () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    for (const f of files) await addFile({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  });

  // ---- библиотека ----
  const search = h('input', { type: 'search', class: 'sb-search', placeholder: 'Найти песню', 'aria-label': 'Найти песню' });
  const lib = h('div', { class: 'sb-lib' });
  search.addEventListener('input', () => refreshLib());
  async function refreshLib() {
    let rows = [];
    try { rows = await sb.list(); } catch (e) { say(e.message || 'Песенник не открылся', true); }
    const shown = filterRows(sortRows(rows), search.value);
    lib.replaceChildren(...(shown.length ? shown.map(libRow) : [h('p', { class: 'hint' }, rows.length ? 'Ничего не нашлось' : 'Песенник пока пуст.')]));
  }
  function libRow(r) {
    return h('div', { class: 'sb-row' },
      h('div', { class: 'sb-row-title' }, r.title, r.onShelf ? h('span', { class: 'sb-badge' }, '🎈 на полке') : null),
      h('div', { class: 'hint' }, [r.dateISO, r.source].filter(Boolean).join(' · ')),
      h('div', { class: 'sb-btns' },
        h('button', { class: 'btn btn-teal', onclick: async () => { await sb.setShelf(r.id, !r.onShelf); refreshLib(); } }, r.onShelf ? 'Убрать с полки' : '🎈 Фёдору на полку'),
        h('button', { class: 'btn btn-ghost', onclick: () => edit(r.id) }, '✏️ Поправить'),
        h('button', { class: 'btn btn-ghost', onclick: () => confirmDialog(el, `Удалить «${r.title}» из песенника?`, 'Удалить', async () => { await sb.remove(r.id); say('Песня удалена'); refreshLib(); }) }, '🗑 Удалить')));
  }
  const bookInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  bookInput.addEventListener('change', async () => {
    const f = bookInput.files?.[0];
    bookInput.value = '';
    if (!f) return;
    try { const n = await sb.importAll(await f.text()); say(`Загружено песен: ${n}`); refreshLib(); } catch (e) { say(e.message || 'Не получилось загрузить', true); }
  });

  el.append(
    h('div', { class: 'topbar' },
      h('button', { class: 'btn btn-ghost', onclick: () => { stopAll(); showScreen('dad', { pass: true }); } }, '◀ Панель'),
      h('h1', { class: 'screen-title' }, '🎼 Песенник')),
    msg,
    h('div', { class: 'sb-grid' },
      h('div', { class: 'sb-col' },
        h('div', { class: 'panel dad-card' },
          h('div', { class: 'panel-title' }, 'Новые файлы'),
          h('div', { class: 'sb-btns' }, h('button', { class: 'btn btn-teal', onclick: () => fileInput.click() }, '➕ Добавить из файла'), saveAll),
          fileInput, queueEmpty),
        queue),
      h('div', { class: 'panel dad-card sb-col' },
        h('div', { class: 'panel-title' }, 'Песни'),
        search, lib,
        h('div', { class: 'sb-btns' },
          h('button', { class: 'btn btn-ghost', onclick: async () => { download(`akkordiy-songbook-${app.today()}.json`, await sb.exportAll()); say('Файл песенника сохранён ✓'); } }, '💾 Песенник в файл'),
          h('button', { class: 'btn btn-ghost', onclick: () => bookInput.click() }, '📂 Загрузить из файла')),
        bookInput)),
  );
  if (params.share === false) say('Файл не получилось принять. Попробуйте поделиться им ещё раз.', true);
  paintQueue();
  refreshLib();
  loadInbox();
}

function mount(el, params, app) {
  app.akkordiy.pose('think');
  app.akkordiy.hide();
  const open = () => { el.replaceChildren(); screen(el, params, app); };
  if (params.pass) open(); else dadGate(el, app, open);
}

export function registerSongbook() {
  registerScreen('songbook', { mount, unmount: stopAll });
}

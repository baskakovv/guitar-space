// Экран «Космический альбом»: список записей, ▶/⏸ (играет только одна), 🗑 с подтверждением в окне приложения, «скачать».
import { h, registerScreen, showScreen } from './screens.js';
import { album as sharedAlbum } from '../store/album.js';
import { dateRu, durationText, lessonLabel, perfLabel } from '../core/album-format.js';
import { downloadBlob, extFor } from './download.js';
import { createPlayback } from './playback.js';
import { hotkeys } from './hotkeys.js';

let cleanup = [];

/** Свободная запись из альбома: урок из одного шага record; конец и «Назад» — снова в альбом. */
export function albumRecordParams(prompt) {
  const id = 'T-album-rec';
  return { lessonId: id, inline: { id, steps: [{ type: 'record', block: 'song', title: 'Моя музыка', seconds: 60, prompt }] }, back: 'album' };
}

export function albumScreen(el, params, app) {
  const album = app.album ?? sharedAlbum;
  const L = app.content.common.album;
  app.akkordiy.pose('explain');
  const list = h('div', { class: 'al-list' });
  const msg = h('div', { class: 'al-msg', 'aria-live': 'polite' });
  let alive = true, playingId = null, seq = 0, tracks = [], barIv = 0;
  const rows = new Map(); // id -> {play, bar, seconds}
  const player = createPlayback(app, {
    onplay: () => paint(), onpause: () => paint(), onend: () => stopAudio(),
  });
  const say = (line) => { msg.textContent = line.text; if (!app.silent) app.akkordiy.say(line); };

  function paint() {
    for (const [id, r] of rows) {
      const on = id === playingId && !player.paused;
      r.play.textContent = on ? '⏸' : '▶';
      r.play.classList.toggle('on', on);
      if (id !== playingId) r.bar.style.width = '0%';
    }
  }
  function stopAudio() {
    seq++; clearInterval(barIv);
    player.stop(); playingId = null; paint();
  }
  async function toggle(t) {
    if (playingId === t.id) { // тот же трек: ⏸ пауза / ▶ дальше
      if (player.paused) player.play().catch(() => {}); else player.pause();
      return;
    }
    stopAudio(); // только один трек за раз
    playingId = t.id; // сразу: второй тап по другому треку не пройдёт мимо
    const my = ++seq;
    try {
      const blob = await album.get(t.id);
      if (!alive || my !== seq) return; // пока грузили, нажали другой трек или ушли с экрана
      player.load(blob);
      barIv = setInterval(() => {
        const r = rows.get(t.id);
        if (r) r.bar.style.width = `${Math.min(100, (player.currentSec / Math.max(1, t.seconds)) * 100)}%`;
      }, 200);
      await player.play();
    } catch (e) {
      console.warn('album play', e);
      if (alive && my === seq) { stopAudio(); say(L.playfail); }
    }
  }

  function confirmDelete(t) {
    const trigger = document.activeElement;
    const close = () => { offEsc(); back.remove(); trigger?.focus?.(); };
    const offEsc = hotkeys.onEscape(() => close()); // Escape закрывает окно подтверждения
    cleanup.push(offEsc); // уход с экрана при открытом окне не оставляет Escape-обработчик
    const no = h('button', { class: 'btn btn-ghost al-btn', onclick: close }, 'Не удалять');
    const yes = h('button', { class: 'btn btn-red al-btn', onclick: async () => {
      close();
      if (playingId === t.id) stopAudio();
      try { await album.remove(t.id); } catch (e) { console.warn(e); if (alive) say(L.delfail); return; }
      if (!alive) return;
      say(L.deleted);
      await load(false);
    } }, 'Удалить');
    const back = h('div', { class: 'modal-back al-modal', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'panel modal' },
        h('div', { class: 'gate-title' }, `Удалить «${t.title}»?`),
        h('div', { class: 'al-sub' }, `${dateRu(t.dateISO)}, ${durationText(t.seconds)}`),
        h('div', { class: 'row2' }, no, yes))); // «Не удалять» первой и в фокусе: случайный Enter ничего не стирает
    el.append(back);
    no.focus?.();
  }

  async function download(t) {
    try { const blob = await album.get(t.id); downloadBlob(blob, `akkordiy-${t.title}-${t.dateISO}.${extFor(blob.type)}`); } catch (e) { console.warn(e); if (alive) say(L.dlfail); }
  }

  function row(t) {
    const play = h('button', { class: 'btn btn-teal al-play', 'aria-label': `Играть: ${t.title}`, onclick: () => toggle(t) }, '▶');
    const bar = h('div', { class: 'al-bar-fill' });
    rows.set(t.id, { play, bar });
    const sub = [perfLabel(t), dateRu(t.dateISO), durationText(t.seconds), lessonLabel(t.lessonId)].filter(Boolean).join(' · ');
    const act = (icon, cap, label, fn) => h('button', { class: 'btn btn-ghost al-act', 'aria-label': label, onclick: fn }, h('span', { class: 'al-act-ico' }, icon), h('span', { class: 'al-act-cap' }, cap));
    return h('div', { class: 'al-row', 'data-id': String(t.id) }, play,
      h('div', { class: 'al-info' }, h('div', { class: 'al-title' }, t.title), h('div', { class: 'al-sub' }, sub), h('div', { class: 'al-bar' }, bar)),
      act('⬇', 'скачать', 'Скачать запись', () => download(t)),
      act('🗑', 'удалить', 'Удалить запись', () => confirmDelete(t)));
  }

  async function load(first = true) {
    stopAudio(); rows.clear();
    try { tracks = await album.list(); } catch (e) {
      console.warn(e); if (!alive) return;
      list.replaceChildren(h('div', { class: 'al-empty' }, L.broken.text)); if (!app.silent) app.akkordiy.say(L.broken); return;
    }
    if (!alive) return;
    list.replaceChildren(...(tracks.length ? tracks.map(row) : [h('div', { class: 'al-empty' }, h('div', { class: 'al-ico' }, '📼'), L.empty.text)]));
    if (first && !app.silent) app.akkordiy.say(tracks.length ? L.start : L.empty);
  }

  el.append(
    h('div', { class: 'topbar gr-top' }, h('button', { class: 'btn btn-ghost', onclick: () => showScreen('home') }, '◀ Домой'), h('div', { class: 'al-head' }, '📼 Космический альбом'),
      h('button', { class: 'btn btn-red al-rec', onclick: () => showScreen('lesson', albumRecordParams(L.record)) }, '⏺ Записать')),
    h('div', { class: 'al' }, list, msg));
  load();
  cleanup.push(() => { alive = false; stopAudio(); });
}

export function unmountAlbum() { cleanup.forEach((f) => f()); cleanup = []; }

export function registerAlbum() {
  registerScreen('album', { mount: albumScreen, unmount: unmountAlbum });
}

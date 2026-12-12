// Экран «Космический альбом»: список записей, ▶/⏸ (играет только одна), 🗑 с подтверждением в окне приложения, «Скачать».
import { h, registerScreen, showScreen } from './screens.js';
import { album } from '../store/album.js';
import { dateRu, durationText } from '../core/album-format.js';
import { downloadBlob, extFor } from './download.js';

let cleanup = [];

function albumScreen(el, params, app) {
  const L = app.content.common.album;
  app.akkordiy.pose('explain');
  const list = h('div', { class: 'al-list' });
  const msg = h('div', { class: 'al-msg', 'aria-live': 'polite' });
  let audio = null, playingId = null, url = null, tracks = [];
  const buttons = new Map(); // id -> кнопка ▶/⏸

  function stopAudio() {
    if (audio) { audio.pause(); audio.src = ''; audio = null; }
    if (url) { URL.revokeObjectURL(url); url = null; }
    if (playingId != null) buttons.get(playingId)?.classList.remove('on');
    if (playingId != null && buttons.get(playingId)) buttons.get(playingId).textContent = '▶';
    playingId = null;
  }
  async function toggle(t) {
    if (playingId === t.id && audio) { // тот же трек: ⏸ пауза / ▶ дальше
      if (audio.paused) audio.play().catch(() => {}); else audio.pause();
      return;
    }
    stopAudio(); // только один трек за раз
    try {
      const blob = await album.get(t.id);
      url = URL.createObjectURL(blob);
      audio = new Audio(url);
      audio.muted = Boolean(app.silent); // ?silent=1: слышно ничего не должно быть
      playingId = t.id;
      const b = buttons.get(t.id);
      audio.onplay = () => { if (b) { b.textContent = '⏸'; b.classList.add('on'); } };
      audio.onpause = () => { if (b && playingId === t.id) { b.textContent = '▶'; b.classList.remove('on'); } };
      audio.onended = () => { if (playingId === t.id) stopAudio(); };
      await audio.play();
    } catch (e) { console.warn('album play', e); stopAudio(); say('Не получилось включить запись'); }
  }
  function say(t) { msg.textContent = t; }

  function confirmDelete(t) {
    const close = () => { back.remove(); trigger?.focus?.(); };
    const trigger = document.activeElement;
    const yes = h('button', { class: 'btn btn-red al-btn', onclick: async () => {
      close();
      if (playingId === t.id) stopAudio();
      try { await album.remove(t.id); } catch (e) { console.warn(e); }
      say(L.deleted.text); if (!app.silent) app.akkordiy.say(L.deleted);
      await load();
    } }, 'Удалить');
    const back = h('div', { class: 'modal-back al-modal', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'panel modal' },
        h('div', { class: 'gate-title' }, `Удалить «${t.title}»?`),
        h('div', { class: 'al-sub' }, `${dateRu(t.dateISO)}, ${durationText(t.seconds)}`),
        h('div', { class: 'row2' }, yes, h('button', { class: 'btn btn-ghost al-btn', onclick: close }, 'Не удалять'))));
    el.append(back);
    yes.focus?.();
  }

  async function download(t) {
    try { const blob = await album.get(t.id); downloadBlob(blob, `akkordiy-${t.title}-${t.dateISO}.${extFor(blob.type)}`); } catch (e) { console.warn(e); say('Не получилось скачать запись'); }
  }

  function row(t) {
    const play = h('button', { class: 'btn btn-teal al-play', 'aria-label': `Играть: ${t.title}`, onclick: () => toggle(t) }, '▶');
    buttons.set(t.id, play);
    return h('div', { class: 'al-row', 'data-id': String(t.id) }, play,
      h('div', { class: 'al-info' }, h('div', { class: 'al-title' }, t.title), h('div', { class: 'al-sub' }, `${dateRu(t.dateISO)} · ${durationText(t.seconds)}`)),
      h('button', { class: 'btn btn-ghost al-act', 'aria-label': 'Скачать запись', onclick: () => download(t) }, '⬇'),
      h('button', { class: 'btn btn-ghost al-act', 'aria-label': 'Удалить запись', onclick: () => confirmDelete(t) }, '🗑'));
  }

  async function load() {
    stopAudio(); buttons.clear();
    try { tracks = await album.list(); } catch (e) {
      console.warn(e); list.replaceChildren(h('div', { class: 'al-empty' }, L.broken.text)); if (!app.silent) app.akkordiy.say(L.broken); return;
    }
    list.replaceChildren(...(tracks.length ? tracks.map(row) : [h('div', { class: 'al-empty' }, h('div', { class: 'al-ico' }, '📼'), L.empty.text)]));
  }

  el.append(
    h('div', { class: 'topbar gr-top' }, h('button', { class: 'btn btn-ghost', onclick: () => showScreen('home') }, '⬅ Домой'), h('div', { class: 'al-head' }, '📼 Космический альбом')),
    h('div', { class: 'al' }, list, msg));
  load().then(() => { if (!app.silent) app.akkordiy.say(tracks.length ? L.start : L.empty); });
  cleanup.push(stopAudio);
}

export function registerAlbum() {
  registerScreen('album', { mount: albumScreen, unmount() { cleanup.forEach((f) => f()); cleanup = []; } });
}

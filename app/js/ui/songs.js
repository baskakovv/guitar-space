// Экран «Мои песни»: репертуар. Список песен из пройденных уроков (остальные — силуэт «?»), карточка с уровнями,
// «🎧 Послушать» и «🎸 Играть». Играет тот же шаг `song`, что и в уроках, через плеер без урока.
import { h, registerScreen, showScreen } from './screens.js';
import { buildRepertoire } from '../core/repertoire.js';
import { tempoText } from '../core/song-tempo.js';
import { isUnlocked, knownNotes } from '../store/progress.js';
import { songbook } from '../store/songbook.js';
import { shelfCards } from './songbook-logic.js';
import { buildPiecesLesson, piecesLevel } from '../songbook/pieces.js';

const LEVEL_ICON = { green: '🟢', yellow: '🟡', red: '🔴' };
const LEVEL_NAME = { green: 'Зелёный', yellow: 'Жёлтый', red: 'Красный' };
const starsText = (n) => '⭐'.repeat(n);

async function songsScreen(el, params, app) {
  const L = app.content.common.songs;
  const order = app.content.planets.order;
  app.akkordiy.pose('explain');
  const lessons = {};
  await Promise.all(order.map((id) => app.content.lesson(id).then((l) => { lessons[id] = l; }, () => {})));
  const state = app.progress.get();
  const rep = buildRepertoire({ lessons, order, state });
  const titles = {}, songs = {};
  await Promise.all(rep.cards.filter((c) => c.known).map((c) => app.content.song(c.id).then((s) => { titles[c.id] = s.title; songs[c.id] = s; }, () => { titles[c.id] = 'Песня'; })));
  rep.cards = rep.cards.filter((c) => songs[c.id]?.kind !== 'etude'); // этюды живут в «Тренировках»
  const say = (line) => { if (!app.silent) app.akkordiy.say(line); };
  const SB = app.content.common.songbook;
  // полка «🎈 Песни от папы» (песенник): нет песен на полке или база не открылась — раздела нет
  let shelf = [];
  try { shelf = shelfCards(await songbook().list(), state); } catch (e) { console.warn('Песенник', e); }

  const body = h('div', { class: 'my-body' });
  const topTitle = h('div', { class: 'al-head' }, '🎵 Мои песни');
  const topBtn = h('button', { class: 'btn btn-ghost my-back' });
  el.append(h('div', { class: 'topbar gr-top' }, topBtn, topTitle), h('div', { class: 'my' }, body));

  function setTop(label, fn, title) { topBtn.textContent = label; topBtn.onclick = fn; topTitle.textContent = title; }

  function play(card, level, listenOnly) {
    const step = { type: 'song', block: 'game', song: card.id, level, prompt: listenOnly ? L.listen : L.play, finger: card.finger[level], listenOnly };
    showScreen('lesson', { lessonId: `S-${card.id}`, bgFrom: card.firstLesson, inline: { id: `S-${card.id}`, steps: [step] } });
  }
  const stars3 = (n) => '⭐'.repeat(n) + '☆'.repeat(3 - n);

  function showList() {
    setTop('◀ Домой', () => showScreen('home'), '🎵 Мои песни');
    const known = rep.cards.filter((c) => c.known);
    if (!known.length) {
      const next = rep.nextLesson;
      const open = next && isUnlocked(state, next, order);
      body.replaceChildren(h('div', { class: 'my-col' }, shelfSection(), h('div', { class: 'al-empty my-empty' },
        h('div', { class: 'al-ico' }, '🎵'), L.empty.text,
        next ? h('button', { class: 'btn btn-gold my-go', onclick: () => (open ? showScreen('lesson', { lessonId: next }) : showScreen('map')) }, open ? '🚀 К уроку' : '🗺 Карта') : null)));
      say(shelf.some((c) => c.isNew) ? SB.fresh : next ? L.next : L.empty);
      return;
    }
    body.replaceChildren(h('div', { class: 'my-col' }, shelfSection(), h('div', { class: 'my-grid' }, ...rep.cards.map((c) => {
      if (!c.known) return h('button', { class: 'my-tile my-locked', 'aria-label': 'Песня закрыта', onclick: () => say(L.locked) }, h('div', { class: 'my-q' }, '?'));
      const chips = c.levels.map((l) => h('span', { class: `my-mini${l.open ? '' : ' off'}` }, LEVEL_ICON[l.level], l.open ? stars3(l.stars) : ''));
      return h('button', { class: 'my-tile', 'data-song': c.id, onclick: () => showCard(c) }, h('div', { class: 'my-name' }, titles[c.id]), h('div', { class: 'my-minis' }, ...chips));
    }))));
    say(shelf.some((c) => c.isNew) ? SB.fresh : L.intro);
  }

  // ---------- полка «🎈 Песни от папы» ----------
  function shelfSection() {
    if (!shelf.length) return null;
    return h('div', { class: 'my-shelf' },
      h('div', { class: 'my-shelf-title' }, '🎈 Песни от папы'),
      h('div', { class: 'my-grid' }, ...shelf.map((c) => h('button', { class: 'my-tile my-dad', 'data-song': c.id, onclick: () => openShelf(c) },
        c.isNew ? h('div', { class: 'my-new' }, 'Новая от папы!') : null,
        h('div', { class: 'my-name' }, c.title),
        h('div', { class: 'my-minis' }, ...c.levels.map((l) => h('span', { class: 'my-mini' }, LEVEL_ICON[l.level], stars3(l.stars))))))));
  }
  async function openShelf(c) {
    let rec = null;
    try { rec = await songbook().get(c.id); } catch (e) { console.warn('Песенник', e); }
    if (!rec) { showList(); return; } // песня не прочиталась — назад к списку, а не пустой экран
    if (c.isNew) { c.isNew = false; songbook().markSeen(c.id).catch((e) => console.warn('Песенник', e)); } // открыл — уже не «новая»
    const { model, fileHash, addedAt, ...song } = rec; // модель файла нужна только папе для правки
    showShelfCard(c, song);
  }
  function playDad(song, level, listenOnly) {
    const id = `B-${song.id.slice(7)}`;
    const step = { type: 'song', block: 'game', song: song.id, songData: song, level, prompt: listenOnly ? L.listen : L.play, listenOnly };
    showScreen('lesson', { lessonId: id, inline: { id, steps: [step] } });
  }
  function showShelfCard(c, song) {
    setTop('◀ Песни', showList, song.title);
    let sel = 'green';
    const best = h('div', { class: 'my-best' });
    const chipEls = new Map();
    const paint = () => {
      for (const [lv, b] of chipEls) b.classList.toggle('on', lv === sel);
      const l = c.levels.find((x) => x.level === sel);
      best.textContent = l.stars ? `Лучшее: ${starsText(l.stars)}` : 'Ещё не играли';
    };
    const chips = c.levels.map((l) => {
      const b = h('button', { class: `my-lv my-lv-${l.level}`, 'aria-label': `${LEVEL_NAME[l.level]} уровень`, onclick: () => { sel = l.level; paint(); } },
        h('span', { class: 'my-lv-ico' }, LEVEL_ICON[l.level]),
        h('span', { class: 'my-lv-stars' }, stars3(l.stars)),
        h('span', { class: 'my-lv-name' }, `${LEVEL_NAME[l.level]} ♩ = ${song.tempo[l.level]}`));
      chipEls.set(l.level, b);
      return b;
    });
    const pieces = () => showScreen('lesson', buildPiecesLesson(song, piecesLevel(song, knownNotes(state, lessons)), app.content.common));
    body.replaceChildren(h('div', { class: 'my-card' },
      h('div', { class: 'my-lvs' }, ...chips), best,
      h('div', { class: 'my-acts' },
        h('button', { class: 'btn btn-teal my-act', onclick: () => playDad(song, 'yellow', true) }, h('span', { class: 'ico' }, '🎧'), 'Послушать'),
        h('button', { class: 'btn btn-teal my-act', onclick: pieces }, h('span', { class: 'ico' }, '🐾'), 'По кусочкам'),
        h('button', { class: 'btn btn-gold my-act', onclick: () => playDad(song, sel, false) }, h('span', { class: 'ico' }, '🎸'), 'Играть'))));
    paint();
    say(SB.shelf);
  }

  function showCard(c) {
    setTop('◀ Песни', showList, titles[c.id]);
    const tempos = songs[c.id]?.tempo ?? {};
    let sel = (c.levels.find((l) => l.playable) ?? c.levels.find((l) => l.open))?.level ?? 'green';
    const best = h('div', { class: 'my-best' });
    const chipEls = new Map();
    const playBtn = h('button', { class: 'btn btn-gold my-act', onclick: () => {
      const l = c.levels.find((x) => x.level === sel);
      if (!l.playable) return say(L.listenOnly);
      play(c, sel, false);
    } }, h('span', { class: 'ico' }, '🎸'), 'Играть');
    const paint = () => {
      for (const [lv, b] of chipEls) b.classList.toggle('on', lv === sel);
      const l = c.levels.find((x) => x.level === sel);
      playBtn.classList.toggle('dim', !l.playable);
      best.textContent = l.stars ? `Лучшее: ${starsText(l.stars)} · темп ${tempoText(l.tempo, tempos[l.level])}` : 'Ещё не играли';
    };
    const chips = c.levels.map((l) => {
      const name = `${LEVEL_NAME[l.level]}${tempos[l.level] ? ` ♩ = ${tempos[l.level]}` : ''}`;
      const b = h('button', { class: `my-lv my-lv-${l.level}${l.open ? '' : ' off'}`, 'aria-label': `${LEVEL_NAME[l.level]} уровень${l.open ? '' : ' закрыт'}`, onclick: () => { if (!l.open) return say(L.lockedLevel); sel = l.level; paint(); } },
        l.open ? null : h('span', { class: 'my-lock' }, '🔒'),
        h('span', { class: 'my-lv-ico' }, LEVEL_ICON[l.level]),
        h('span', { class: 'my-lv-stars' }, l.open ? stars3(l.stars) : '\u00a0'),
        h('span', { class: 'my-lv-name' }, name));
      chipEls.set(l.level, b);
      return b;
    });
    body.replaceChildren(h('div', { class: 'my-card' },
      h('div', { class: 'my-lvs' }, ...chips), best,
      h('div', { class: 'my-acts' },
        h('button', { class: 'btn btn-teal my-act', onclick: () => play(c, sel, true) }, h('span', { class: 'ico' }, '🎧'), 'Послушать'),
        playBtn)));
    paint();
    say(L.card);
  }

  if (params.song?.startsWith?.('custom:')) { const c = shelf.find((x) => x.id === params.song); if (c) return openShelf(c); }
  if (params.song) { const c = rep.cards.find((x) => x.id === params.song && x.known); if (c) return showCard(c); }
  showList();
}

export function registerSongs() {
  registerScreen('songs', { mount: songsScreen });
}

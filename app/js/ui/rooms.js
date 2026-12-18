// Корабль: пять комнат на одном экране home. Что открыто и починено — core/ship.js, музыканты — core/heroes.js.
import { h, showScreen } from './screens.js';
import { akkordiyLevel, nextLesson, daysWithGuitar } from '../store/progress.js';
import { fuelNeed, needsFuel } from '../core/fuel.js';
import { shipParts, decorOpen, capsOf, wearCap, toggleDecor, careToday } from '../core/ship.js';
import { HEROES, heroSrc, playPhrase } from '../core/heroes.js';
import { MUSICIANS, musiciansOf } from '../core/band.js';
import { dayBadge } from './trainings-logic.js';

export const ROOMS = ['bridge', 'engine', 'practice', 'stage', 'cabin'];
const NAMES = { bridge: ['🚀', 'Мостик'], engine: ['⚙️', 'Двигатель'], practice: ['🥁', 'Репетиция'], stage: ['🎻', 'Концерт'], cabin: ['🏠', 'Каюта'] };
export const CARE_NAMES = { feed: ['🐟', 'Рыбка'], wash: ['🫧', 'Умыться'], sleep: ['🌙', 'Поспать'] };
const lessonsWord = (n) => { const m = n % 100, d = n % 10; return m >= 11 && m <= 14 ? 'уроков' : d === 1 ? 'урок' : d >= 2 && d <= 4 ? 'урока' : 'уроков'; };

let last = 'bridge'; // «Домой» возвращает в ту же комнату
const greeted = new Set(); // о комнате Аккордий рассказывает один раз за запуск

const big = (icon, label, onclick, cls = 'btn-teal') => h('button', { class: `btn ${cls} room-btn`, onclick }, h('span', { class: 'ico' }, icon), h('span', {}, label));
const pic = (src, cls, fallback) => { const i = h('img', { class: cls, src, alt: '', draggable: 'false' }); i.addEventListener('error', () => { if (fallback) i.replaceWith?.(h('span', { class: `${cls} pic-emoji` }, fallback)); else i.hidden = true; }); return i; };

/** Мостик: новый урок, карта, тюнер, грамота. */
function bridge(app, { go }) {
  const st = app.progress.get(), next = nextLesson(st, app.content.planets.order), C = app.content.common;
  const fly = () => { if (next) return go('lesson', { lessonId: next }); app.akkordiy.pose('celebrate'); app.akkordiy.say(C.allDone); };
  const main = st.current
    ? [h('button', { class: 'btn btn-gold btn-huge', 'data-main': true, onclick: () => go('lesson', { lessonId: st.current.lessonId, step: st.current.step }) }, '▶️ Продолжить полёт'), h('button', { class: 'btn btn-teal', onclick: fly }, '🚀 Полёт дня')]
    : [h('button', { class: 'btn btn-gold btn-huge', onclick: fly }, '🚀 Полёт дня')];
  return h('div', { class: 'room-side' }, main, h('div', { class: 'row3' }, big('🗺', 'Карта', () => go('map')), big('🎸', 'Тюнер', () => go('tuner')), big('📖', 'Грамота', () => go('gramota'))));
}

/** Двигатель: бак и ремонт. */
function engine(app, { go }) {
  const st = app.progress.get(), next = nextLesson(st, app.content.planets.order), need = fuelNeed(st, app.today()), have = st.fuel?.sec ?? 0;
  const pct = need > 0 ? Math.min(100, Math.round((have / need) * 100)) : 100, ship = shipParts(st, app.content.planets, app.content.ship.parts);
  const tank = h('div', { class: `fuel-tank${pct >= 100 ? ' full' : ''}` }, h('div', { class: 'fuel-fill', style: { height: `${pct}%` } }), h('div', { class: 'fuel-text' }, `${pct} %`));
  const act = next ? (needsFuel(st, next, app.today())
    ? h('button', { class: 'btn btn-gold btn-huge', onclick: () => go('fuel', { then: next }) }, '⛽ Заправить корабль')
    : h('button', { class: 'btn btn-gold btn-huge', onclick: () => go('lesson', { lessonId: next }) }, '🚀 Летим!')) : null;
  return h('div', { class: 'room-side' },
    h('div', { class: 'panel eng-fuel' }, tank, h('div', { class: 'eng-col' }, h('div', { class: 'panel-title' }, 'Топливо'), act)),
    h('div', { class: 'panel' }, h('div', { class: 'panel-title' }, `Ремонт: ${ship.done} из ${ship.total}`),
      h('div', { class: 'eng-parts' }, ship.parts.map((p) => h('div', { class: `eng-part${p.ok ? ' ok' : ''}${p === ship.parts[ship.done] ? ' next' : ''}`, title: p.title }, p.ok ? '✓' : '🔧'))),
      h('div', { class: 'eng-next' }, ship.next ? `Дальше чиним: ${ship.next.title}` : 'Корабль как новый!')));
}

/** Репетиция: ритм, дуэль и тренировки. */
function practice(app, { go, startDay }) {
  return h('div', { class: 'room-side room-grid' },
    big('🚂', 'Ритм', () => go('rhythm', { tab: 'kid' }), 'btn-gold'), big('⚔️', 'Дуэль с папой', () => go('rhythm', { tab: 'duel' }), 'btn-gold'),
    big('⭐', 'Тренировка дня', () => startDay(app)), big('🎯', 'Тренировки', () => go('trainings')), big('👨', 'Папин ритм', () => go('rhythm', { tab: 'dad' }), 'btn-ghost'));
}

/** Концертный зал: музыканты на сцене, песни и альбом. */
function stage(app, { go }, ctl) {
  const back = new Set(musiciansOf(app.progress.get(), app.content.planets));
  if (back.size) app.audio.band?.load([...back]);
  const row = MUSICIANS.map((who) => {
    const ok = back.has(who), img = pic(heroSrc(who, 'wave'), 'mus-pic', ok ? '🎵' : '❔');
    const b = h('button', { class: `mus${ok ? '' : ' lost'}`, 'aria-label': ok ? `${HEROES[who].name}, ${HEROES[who].role}` : 'Музыкант потерян' }, img, h('span', { class: 'mus-name' }, ok ? HEROES[who].name : '?'));
    b.addEventListener('click', () => {
      app.audio.synth.cancel?.();
      if (!ok) { app.akkordiy.pose('think'); app.akkordiy.say(app.content.common.ship.lost); return; }
      img.src = heroSrc(who, 'play'); clearTimeout(ctl[who]);
      ctl[who] = setTimeout(() => { img.src = heroSrc(who, 'wave'); }, 2600);
      playPhrase(who, app.audio, { alive: () => !ctl.off });
    });
    return b;
  });
  return h('div', { class: 'room-wide' }, h('div', { class: 'mus-row' }, row), h('div', { class: 'row2' }, big('🎵', 'Песни', () => go('songs'), 'btn-gold'), big('📼', 'Альбом', () => go('album'))));
}

/** Каюта: гардероб, вещи, игра нотами и уход. */
function cabin(app, { go }) {
  const items = app.content.ship.decor, box = h('div', { class: 'cab-list' }), room = h('div', { class: 'cab-room' });
  let tab = 'caps';
  const tabs = { caps: h('button', { class: 'btn cab-tab', onclick: () => show('caps') }, '🧢 Кепки'), decor: h('button', { class: 'btn cab-tab', onclick: () => show('decor') }, '🪐 Вещи') };
  const card = (title, got, on, img, sub, tap) => h('button', { class: `cab-card${got ? '' : ' locked'}${on ? ' on' : ''}`, 'aria-pressed': String(Boolean(on)), onclick: tap }, img, h('span', { class: 'cab-title' }, title), sub ? h('span', { class: 'cab-sub' }, sub) : null);
  function paint() {
    const st = app.progress.get(), open = decorOpen(st, items), n = Object.keys(st.done).length;
    room.replaceChildren(...Object.entries(st.look.decor).filter(([, id]) => open.has(id)).map(([slot, id]) => pic(`assets/items/${id}.webp`, `decor decor-${slot}`)));
    for (const [k, b] of Object.entries(tabs)) b.className = `btn cab-tab ${k === tab ? 'btn-gold' : 'btn-ghost'}`;
    box.replaceChildren(...(tab === 'caps'
      ? capsOf(st, app.content.planets).map((c) => card(c.label, c.got, st.look.cap === c.id, pic(`assets/caps/${c.id}.webp`, 'cab-pic', '🧢'), null, () => {
        if (!c.got) return;
        app.progress.update((s) => wearCap(s, s.look.cap === c.id ? null : c.id)); app.akkordiy.wear(app.progress.get().look.cap); app.akkordiy.pose('celebrate'); paint();
      }))
      : items.map((d) => card(d.title, open.has(d.id), st.look.decor[d.slot] === d.id, pic(`assets/items/${d.id}.webp`, 'cab-pic', '🎁'), open.has(d.id) ? null : `ещё ${d.need - n} ${lessonsWord(d.need - n)}`, () => { if (open.has(d.id)) { app.progress.update((s) => toggleDecor(s, items, d.id)); paint(); } }))));
  }
  function show(t) { tab = t; paint(); }
  const done = careToday(app.progress.get(), app.today());
  paint();
  return [room, h('div', { class: 'room-side' },
    h('div', { class: 'row2' }, big('🎸', 'Играй нотами', () => go('cabin', { mode: 'play' }), 'btn-gold')),
    h('div', { class: 'row3' }, Object.entries(CARE_NAMES).map(([k, [icon, label]]) => big(icon, done.has(k) ? `${label} ✓` : label, () => go('cabin', { mode: k })))),
    h('div', { class: 'panel cab-box' }, h('div', { class: 'cab-tabs' }, tabs.caps, tabs.decor), box))];
}

const VIEWS = { bridge, engine, practice, stage, cabin };

/** Рисует комнату; возвращает уборку. go и startDay подменяются в тестах. */
export function roomScreen(el, { room, greet = false } = {}, app, { go = showScreen, startDay = () => {} } = {}) {
  const now = ROOMS.includes(room) ? room : ROOMS.includes(last) && room === undefined ? last : 'bridge'; last = now;
  const st = app.progress.get(), lv = akkordiyLevel(st.xp), C = app.content.common, ctl = { off: false };
  if (globalThis.document?.body?.dataset) document.body.dataset.room = now;
  app.akkordiy.pose(now === 'stage' ? 'guitar' : 'wave');
  globalThis.document?.getElementById?.('akk')?.animate?.([{ transform: 'translateX(-38%)' }, { transform: 'translateX(-12%) translateY(-10px)' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' }); // вошёл в комнату
  const view = VIEWS[now](app, { go, startDay }, ctl);
  el.append(
    h('div', { class: 'home-top' },
      h('h1', { class: 'screen-title room-title' }, NAMES[now][1]),
      h('div', { class: 'panel plate' }, h('div', { class: 'plate-title' }, `Уровень ${lv.level}`), h('div', { class: 'bar', title: `${lv.into} из ${lv.need}` }, h('div', { class: 'bar-fill', style: { width: `${lv.into}%` } }))),
      h('div', { class: 'panel plate' }, h('div', { class: 'plate-title day-badge' }, dayBadge(daysWithGuitar(st)))),
      h('button', { class: 'btn btn-ghost dad-btn', 'aria-label': 'Папа', onclick: () => go('dad') }, '👨 Папа')),
    h('div', { class: `room room-${now}` }, view),
    h('nav', { class: 'rooms-nav' }, ROOMS.map((r) => h('button', { class: `rooms-tab${r === now ? ' on' : ''}`, 'aria-current': r === now ? 'page' : null, onclick: () => { if (r !== now) go('home', { room: r }); } }, h('span', { class: 'ico' }, NAMES[r][0]), h('span', {}, NAMES[r][1])))));
  if (!greet && now !== 'bridge' && !greeted.has(now)) { greeted.add(now); app.akkordiy.say(C.ship[now]); }
  return () => { ctl.off = true; for (const who of MUSICIANS) clearTimeout(ctl[who]); app.audio.synth.cancel?.(); if (globalThis.document?.body?.dataset) delete document.body.dataset.room; };
}

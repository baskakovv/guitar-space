// Карта космоса: планеты и уроки-звёздочки.
import { h, registerScreen, showScreen } from './screens.js';
import { isUnlocked, planetDone } from '../store/progress.js';

export const planetTitle = (st, p) => st.planetNames[p.id] || p.title;

function lessonStar(app, st, order, planet, id, idx) {
  const done = st.done[id];
  const open = isUnlocked(st, id, order);
  const kind = done ? 'done' : open ? 'open' : 'locked';
  const stars = done ? '★'.repeat(done.stars) + '☆'.repeat(3 - done.stars) : '';
  const btn = h('button', {
    class: `star star-${kind}`,
    'aria-label': `Урок ${idx + 1}${done ? `, звёзд: ${done.stars}` : open ? '' : ', закрыт'}`,
    onclick: () => {
      if (kind === 'locked') {
        app.akkordiy.pose('oops');
        app.akkordiy.say(app.content.common.locked).then(() => app.akkordiy.pose('guitar'));
        return;
      }
      showScreen('lesson', { lessonId: id });
    },
  },
  h('span', { class: 'star-num' }, kind === 'locked' ? '🔒' : String(idx + 1)),
  stars ? h('span', { class: 'star-stars' }, stars) : null);
  return btn;
}

function planetPanel(app, st, planet) {
  const order = app.content.planets.order;
  const opened = isUnlocked(st, planet.lessons[0], order);
  if (!opened) {
    return h('div', { class: 'panel planet planet-unknown' },
      h('div', { class: 'planet-orb unknown' }, '?'),
      h('div', { class: 'planet-name' }, 'Неизвестная планета'),
      h('div', { class: 'plate-sub' }, 'Долетим — узнаем!'));
  }
  const color = st.planetColors[planet.id];
  const finished = planetDone(st, planet);
  const orb = h('div', {
    class: 'planet-orb',
    style: { backgroundImage: `url(${planet.bg})`, boxShadow: color ? `0 0 28px 6px ${color}` : null, borderColor: color || null },
  });
  return h('div', { class: 'panel planet' },
    h('div', { class: 'planet-head' }, orb,
      h('div', { class: 'planet-name' }, planetTitle(st, planet))),
    h('div', { class: 'stars-grid' }, planet.lessons.map((id, i) => lessonStar(app, st, order, planet, id, i))),
    finished ? h('button', {
      class: 'btn btn-gold',
      onclick: () => showScreen('name-planet', { planetId: planet.id }),
    }, st.planetNames[planet.id] ? '✏️ Имя' : '🪐 Назови планету') : null);
}

function mapScreen(el, params, app) {
  const st = app.progress.get();
  app.akkordiy.pose('guitar');
  el.append(
    h('div', { class: 'topbar' },
      h('button', { class: 'btn btn-ghost', onclick: () => showScreen('home') }, '⬅ Домой'),
      h('h1', { class: 'screen-title' }, 'Карта космоса')),
    h('div', { class: 'planets' }, app.content.planets.planets.map((p) => planetPanel(app, st, p))),
  );
}

export function registerMap() {
  registerScreen('map', { mount: mapScreen });
}

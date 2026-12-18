// Карта космоса: маршрут планет и уроки-звёздочки выбранной планеты.
import { h, registerScreen, showScreen } from './screens.js';
import { isUnlocked, planetDone, nextLesson } from '../store/progress.js';
import { planetColor } from '../core/ship.js';
import { heroSrc } from '../core/heroes.js';

export const planetTitle = (st, p) => st.planetNames[p.id] || p.title;

function lessonStar(app, st, order, id, idx, go) {
  const done = st.done[id];
  const open = isUnlocked(st, id, order);
  const kind = done ? 'done' : open ? 'open' : 'locked';
  const stars = done ? '★'.repeat(done.stars) + '☆'.repeat(3 - done.stars) : '';
  const btn = h('button', {
    class: `star star-${kind}`, 'data-main': kind === 'open' ? true : null, // следующий урок — сюда покажет пальчик
    'aria-label': `Урок ${idx + 1}${done ? `, звёзд: ${done.stars}` : open ? '' : ', закрыт'}`,
    onclick: () => {
      if (kind === 'locked') {
        app.akkordiy.pose('oops');
        app.akkordiy.say(app.content.common.locked).then(() => app.akkordiy.pose('guitar'));
        return;
      }
      go('lesson', { lessonId: id });
    },
  },
  h('span', { class: 'star-num' }, kind === 'locked' ? '🔒' : String(idx + 1)),
  stars ? h('span', { class: 'star-stars' }, stars) : null);
  return btn;
}

const opened = (app, st, p) => isUnlocked(st, p.lessons[0], app.content.planets.order);

/** Волнистая дорожка через центры остановок. */
function trail(n) {
  const x = (i) => ((i + 0.5) / n) * 600, y = (i) => (i % 2 ? 78 : 22);
  const path = Array.from({ length: n - 1 }, (_, i) => `C${(x(i) + x(i + 1)) / 2} ${y(i)} ${(x(i) + x(i + 1)) / 2} ${y(i + 1)} ${x(i + 1)} ${y(i + 1)}`).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 100' preserveAspectRatio='none'><path d='M${x(0)} ${y(0)}${path}' fill='none' stroke='#ffe27a' stroke-width='5' stroke-linecap='round' stroke-dasharray='0.1 11' vector-effect='non-scaling-stroke'/></svg>`;
  return h('div', { class: 'route-line', style: { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` } });
}

/** Остановка маршрута: шар планеты, музыкант и имя. Немая планета серая, цвет возвращается с уроками. */
function stop(app, st, p, i, on, tap) {
  if (!opened(app, st, p)) {
    return h('button', { class: `stop${i % 2 ? ' low' : ''}`, 'aria-pressed': String(on), 'aria-label': 'Неизвестная планета', onclick: tap }, h('span', { class: 'planet-orb unknown' }, '?'));
  }
  const color = st.planetColors[p.id], gray = 1 - planetColor(st, p);
  const orb = h('span', { class: 'planet-orb', style: { backgroundImage: `url(${p.bg})`, backgroundPosition: p.orb ?? null, borderColor: color || null, filter: gray > 0 ? `grayscale(${gray.toFixed(2)}) brightness(${(1 - gray * 0.3).toFixed(2)})` : null } });
  const hero = p.musician ? h('img', { class: `stop-hero${planetDone(st, p) ? '' : ' lost'}`, src: heroSrc(p.musician, 'wave'), alt: '', draggable: 'false' }) : null;
  hero?.addEventListener('error', () => { hero.hidden = true; });
  return h('button', { class: `stop${i % 2 ? ' low' : ''}`, 'aria-pressed': String(on), onclick: tap }, orb, hero, h('span', { class: 'stop-name' }, planetTitle(st, p)));
}

function planetPanel(app, st, planet, go) {
  if (!opened(app, st, planet)) return [h('div', { class: 'planet-name' }, 'Неизвестная планета'), h('div', { class: 'plate-sub' }, 'Долетим — узнаем!')];
  const order = app.content.planets.order;
  return [
    h('div', { class: 'planet-head' }, h('div', { class: 'planet-name' }, planetTitle(st, planet)),
      planetDone(st, planet) ? h('button', { class: 'btn btn-gold planet-rename', onclick: () => go('name-planet', { planetId: planet.id }) }, st.planetNames[planet.id] ? '✏️ Имя' : '🪐 Назови планету') : null),
    h('div', { class: 'stars-grid' }, planet.lessons.map((id, i) => lessonStar(app, st, order, id, i, go)))];
}

/** go подменяется в тестах; planetId — какую планету открыть сразу. */
export function mapScreen(el, { planetId } = {}, app, { go = showScreen } = {}) {
  const st = app.progress.get(), { planets, order } = app.content.planets, next = nextLesson(st, order);
  let now = planets.find((p) => p.id === planetId) ?? planets.find((p) => p.lessons.includes(next)) ?? planets.at(-1);
  app.akkordiy.pose('guitar');
  const panel = h('div', { class: 'panel planet' });
  const stops = planets.map((p, i) => stop(app, st, p, i, p === now, () => pick(p)));
  function pick(p) {
    now = p;
    stops.forEach((b, i) => b.setAttribute('aria-pressed', String(planets[i] === now)));
    panel.replaceChildren(...planetPanel(app, st, now, go));
  }
  pick(now);
  el.append(
    h('div', { class: 'topbar' },
      h('button', { class: 'btn btn-ghost', onclick: () => go('home') }, '◀ Домой'),
      h('h1', { class: 'screen-title' }, 'Карта космоса')),
    h('div', { class: 'route' }, trail(planets.length), stops),
    panel);
}

export function registerMap() {
  registerScreen('map', { mount: (el, params, app) => { mapScreen(el, params, app); } });
}

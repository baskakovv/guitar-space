// Имя планеты: после последнего урока планеты Фёдор (с папой) называет её и выбирает цвет.
import { h, registerScreen, showScreen } from './screens.js';
import { planetDone } from '../store/progress.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const PLANET_COLORS = ['#ff4d4d', '#ff9f1c', '#ffd60a', '#3ddc84', '#4cc9f0', '#9b5de5'];

function namePlanet(el, params, app) {
  const planet = app.content.planets.planets.find((p) => p.id === params.planetId);
  const st = app.progress.get();
  if (!planet || !planetDone(st, planet)) return showScreen('map');
  let color = st.planetColors[planet.id] || PLANET_COLORS[4];
  const orb = h('div', { class: 'planet-orb big', style: { backgroundImage: `url(${planet.bg})` } });
  const paintOrb = () => { orb.style.boxShadow = `0 0 40px 10px ${color}`; orb.style.borderColor = color; };
  paintOrb();

  const input = h('input', {
    class: 'name-input', type: 'text', maxlength: '20', autocomplete: 'off',
    placeholder: 'Имя планеты', value: st.planetNames[planet.id] || '',
  });
  const done = h('button', { class: 'btn btn-gold btn-huge', disabled: true, onclick: finish }, '✅ Готово');
  const sync = () => { done.disabled = input.value.trim().length === 0; };
  input.addEventListener('input', sync);
  sync();

  const dots = PLANET_COLORS.map((c) => {
    const d = h('button', {
      class: `dot ${c === color ? 'sel' : ''}`, style: { background: c }, 'aria-label': `Цвет ${c}`,
      onclick: () => { color = c; paintOrb(); dots.forEach((x) => x.classList.toggle('sel', x === d)); },
    });
    return d;
  });

  function finish() {
    const name = input.value.trim().slice(0, 20);
    if (!name) return;
    const r = planet.reward;
    const first = r && !app.progress.get().rewards.includes(r.id);
    app.progress.update((s) => ({
      ...s,
      planetNames: { ...s.planetNames, [planet.id]: name },
      planetColors: { ...s.planetColors, [planet.id]: color },
      xp: first ? s.xp + (r.xp || 0) : s.xp,
      rewards: first ? [...s.rewards, r.id] : s.rewards,
    }));
    app.audio.synth.chime('star');
    app.akkordiy.pose('celebrate');
    app.akkordiy.say(pick(app.content.common.planetDone));
    el.replaceChildren(h('div', { class: 'center-wrap' },
      h('div', { class: 'panel celebrate' },
        h('div', { class: 'gate-title' }, 'Планета названа!'),
        orb,
        h('div', { class: 'planet-name big' }, name),
        first && r ? h('div', { class: 'reward' },
          h('img', { src: `assets/caps/${r.id}.webp`, alt: r.label, onerror: (e) => e.target.replaceWith(h('span', { class: 'cap-emoji' }, '🧢')) }),
          h('div', {}, `${r.label} · +${r.xp} ✨`)) : null,
        h('button', { class: 'btn btn-teal', onclick: () => showScreen('map') }, '🗺 На карту'))));
  }

  app.akkordiy.pose('explain');
  el.append(h('div', { class: 'center-wrap' },
    h('div', { class: 'panel name-panel' },
      h('div', { class: 'gate-title' }, 'Как назовём планету?'),
      orb, input,
      h('div', { class: 'dots' }, dots),
      done,
      h('button', { class: 'btn btn-ghost', onclick: () => showScreen('map') }, '◀ Потом'))));
  app.akkordiy.say(app.content.common.namePlanet);
}

export function registerNamePlanet() {
  registerScreen('name-planet', { mount: namePlanet });
}

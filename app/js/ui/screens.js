// Реестр экранов: registerScreen(name, {mount(el, params, app), unmount?()}) и showScreen(name, params).
const registry = new Map();
let root = null;
let appRef = null;
let current = null;
let token = 0;

/** Мини-хелпер для DOM: h('button', {class:'btn', onclick}, 'Текст', child…). */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

export function initScreens(rootEl, app) {
  root = rootEl;
  appRef = app;
}

export function registerScreen(name, def) {
  registry.set(name, def);
}

export function hasScreen(name) {
  return registry.has(name);
}

const TITLES = { lesson: 'Урок', tuner: 'Тюнер', album: 'Альбом', gramota: 'Шпаргалка', songs: 'Мои песни' };

// Экран, которого ещё нет: не падаем, а честно говорим «скоро».
function placeholder(name) {
  return {
    mount(el, params, app) {
      app.akkordiy.pose('think');
      el.append(
        h('div', { class: 'panel center-panel' },
          h('h1', {}, `${TITLES[name] ?? 'Этот экран'} — скоро!`),
          h('p', {}, 'Корабль ещё достраивается.'),
          h('button', { class: 'btn btn-teal', onclick: () => showScreen('home') }, '🏠 Домой')),
      );
    },
  };
}

export async function showScreen(name, params = {}) {
  const my = ++token;
  if (current?.def.unmount) {
    try { current.def.unmount(); } catch (e) { console.warn('unmount', e); }
  }
  current = null;
  if (appRef) {
    appRef.voice.stop();
    appRef.akkordiy.clear();
    appRef.akkordiy.show();
  }
  root.replaceChildren();
  document.body.dataset.screen = name;
  const def = registry.get(name) ?? placeholder(name);
  const el = h('section', { class: `screen screen-${name}` });
  root.append(el);
  current = { def, el };
  try {
    await def.mount(el, params, appRef);
  } catch (e) {
    console.error(`Экран «${name}» не открылся`, e);
    if (my === token) {
      el.replaceChildren(h('div', { class: 'panel center-panel' },
        h('h1', {}, 'Ой, что-то сломалось'),
        h('button', { class: 'btn btn-teal', onclick: () => showScreen('home') }, '🏠 Домой')));
    }
  }
}

// Аккордий: поза + пузырь с репликой. say() озвучивает через voice и показывает текст.
import { h } from './screens.js';

export const POSES = ['wave', 'explain', 'guitar', 'celebrate', 'oops', 'think'];

export function createAkkordiy(el, voice, { base = 'assets/akkordiy/' } = {}) {
  const img = h('img', { class: 'akk-img', alt: 'Кот Аккордий', draggable: 'false', src: `${base}wave.webp` });
  const text = h('div', { class: 'bubble-text' });
  const bubble = h('div', { class: 'bubble', hidden: true, onclick: () => clear() }, text);
  el.append(img, bubble);
  POSES.forEach((p) => { new Image().src = `${base}${p}.webp`; }); // прогрев кэша

  let sayToken = 0;
  let hideTimer = null;
  let talking = false;

  voice.onSpeaking?.((s) => { talking = s; el.classList.toggle('talking', s); });

  function pose(name) {
    if (!POSES.includes(name)) name = 'wave';
    if (img.dataset.pose === name) return;
    img.dataset.pose = name;
    img.src = `${base}${name}.webp`;
  }

  function clear() {
    sayToken++;
    clearTimeout(hideTimer);
    bubble.hidden = true;
  }

  async function say(line) {
    const l = typeof line === 'string' ? { text: line } : line;
    const my = ++sayToken;
    clearTimeout(hideTimer);
    text.textContent = l.text;
    bubble.hidden = false;
    bubble.classList.remove('pop');
    void bubble.offsetWidth;
    bubble.classList.add('pop');
    try { await voice.say(l); } catch (e) { console.warn('say failed', e); }
    if (my !== sayToken) return;
    // Текст остаётся ещё подольше: ребёнок читает по слогам.
    const wide = document.body?.dataset?.layout === 'wide'; // облачко-тост над сценой не должно висеть долго
    hideTimer = setTimeout(() => { if (my === sayToken) bubble.hidden = true; }, wide ? 1800 : Math.max(8000, l.text.length * 180));
  }

  return {
    pose,
    say,
    clear,
    hide() { clear(); el.hidden = true; },
    show() { el.hidden = false; },
    get talking() { return talking; },
  };
}

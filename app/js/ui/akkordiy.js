// Аккордий: поза + пузырь с репликой. say() озвучивает через voice и показывает текст.
import { h } from './screens.js';
import { splitTerms } from '../core/terms.js';

export const POSES = ['wave', 'explain', 'guitar', 'celebrate', 'oops', 'think'];

/**
 * createAkkordiy(el, voice, {base, matcher, onTerm(term), termsOn()}): термины словарика в реплике подчёркнуты пунктиром
 * и нажимаются (onTerm). termsOn() — настройка папы settings.explainTaps; без неё/без matcher реплика — обычный текст.
 */
export function createAkkordiy(el, voice, { base = 'assets/akkordiy/', matcher = null, onTerm = null, termsOn = () => true } = {}) {
  const img = h('img', { class: 'akk-img', alt: 'Кот Аккордий', draggable: 'false', src: `${base}wave.webp` });
  const text = h('div', { class: 'bubble-text' });
  const bubble = h('div', { class: 'bubble', hidden: true, onclick: () => clear() }, text);
  el.append(img, bubble);
  // простой сервер (python -m http.server) иногда рвёт соединение при пачке запросов: пробуем загрузить позу ещё раз
  let retries = 0;
  img.addEventListener('error', () => {
    if (retries++ >= 3) return;
    const url = img.getAttribute('src').split('?')[0];
    setTimeout(() => { img.src = `${url}?r=${retries}`; }, 400 * retries);
  });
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
    const segs = matcher && onTerm && termsOn() ? splitTerms(l.text, matcher) : null;
    const hasTerms = Boolean(segs?.some((s) => s.term));
    if (hasTerms) {
      const tap = (term) => (ev) => { ev.stopPropagation?.(); onTerm(term); };
      text.replaceChildren(...segs.map((s) => (s.term
        ? h('span', { class: 'term', role: 'button', tabindex: '0', text: s.text, onclick: tap(s.term),
          onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault?.(); tap(s.term)(ev); } } })
        : document.createTextNode(s.text))));
    } else text.textContent = l.text;
    bubble.hidden = false;
    bubble.classList.remove('pop');
    void bubble.offsetWidth;
    bubble.classList.add('pop');
    try { await voice.say(l); } catch (e) { console.warn('say failed', e); }
    if (my !== sayToken) return;
    // Текст остаётся ещё подольше: ребёнок читает по слогам.
    const wide = document.body?.dataset?.layout === 'wide'; // облачко-тост над сценой не должно висеть долго
    // реплика с подчёркнутыми словами висит не меньше 6 с: ребёнок читает по слогам и должен успеть нажать
    const hold = wide ? 1800 : Math.max(8000, l.text.length * 180);
    hideTimer = setTimeout(() => { if (my === sayToken) bubble.hidden = true; }, hasTerms ? Math.max(6000, hold) : hold);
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

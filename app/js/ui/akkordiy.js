// Аккордий: поза + пузырь с репликой. say() озвучивает через voice и показывает текст.
import { h } from './screens.js';
import { splitTerms } from '../core/terms.js';

export const POSES = ['wave', 'explain', 'guitar', 'celebrate', 'oops', 'think'];

/** Где голова на рисунке позы: центр кепки (доли ширины и высоты), ширина кепки (доля ширины рисунка), наклон в градусах. Подобрано по рисункам. */
export const CAP_AT = {
  wave: [0.565, 0.062, 0.5, 10], explain: [0.535, 0.058, 0.53, 10], guitar: [0.455, 0.075, 0.45, 8],
  celebrate: [0.585, 0.052, 0.53, 14], oops: [0.385, 0.068, 0.58, 8], think: [0.545, 0.045, 0.6, 14],
};

/**
 * Сколько реплика висит после голоса (мс). Голос её уже прочитал, а в упражнениях (широкая раскладка) тот же текст есть
 * в карточке шага — облачко не должно подолгу закрывать кнопки. С подчёркнутыми словами — чуть дольше, чтобы успеть нажать.
 */
export function bubbleHoldMs({ wide = false, terms = false } = {}) {
  if (wide) return terms ? 2500 : 1200;
  return terms ? 4000 : 3000;
}

/**
 * createAkkordiy(el, voice, {base, matcher, onTerm(term), termsOn()}): термины словарика в реплике подчёркнуты пунктиром
 * и нажимаются (onTerm). termsOn() — настройка папы settings.explainTaps; без неё/без matcher реплика — обычный текст.
 */
export function createAkkordiy(el, voice, { base = 'assets/akkordiy/', matcher = null, onTerm = null, termsOn = () => true } = {}) {
  const img = h('img', { class: 'akk-img', alt: 'Кот Аккордий', draggable: 'false', src: `${base}wave.webp` });
  const text = h('div', { class: 'bubble-text' });
  const bubble = h('div', { class: 'bubble', hidden: true }, text);
  const cap = h('img', { class: 'akk-cap', alt: '', draggable: 'false' });
  cap.hidden = true;
  cap.addEventListener('error', () => { cap.hidden = true; });
  const body = h('div', { class: 'akk-body' }, img, cap); // кепка привязана к рисунку кота, а не к углу экрана
  el.append(body, bubble);
  let worn = null;
  function placeCap(name) {
    const [x, y0, w, rot] = CAP_AT[name] ?? CAP_AT.wave, y = y0 - (worn === 'cap-snow' ? 0.02 : 0); // у снежной кепки меховой козырёк ниже
    cap.style.left = `${x * 100}%`; cap.style.top = `${y * 100}%`; cap.style.width = `${w * 100}%`;
    cap.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`;
  }
  placeCap('wave');
  // Облачко нажатия не перехватывает (pointer-events: none, кроме подчёркнутых слов), а любое касание экрана его прячет:
  // ребёнок жмёт кнопку под репликой — реплика уходит. Касание подчёркнутого слова открывает объяснение, облачко остаётся.
  globalThis.document?.addEventListener?.('pointerdown', (e) => {
    if (bubble.hidden || e?.target?.closest?.('.term')) return;
    clear();
  }, true);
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
    placeCap(name);
  }
  /** Кепка из гардероба (id из assets/caps) или null. */
  function wear(id) {
    worn = id; placeCap(img.dataset.pose ?? 'wave');
    cap.hidden = !id;
    if (id) cap.src = `assets/caps/${id}.webp`;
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
    const wide = document.body?.dataset?.layout === 'wide';
    hideTimer = setTimeout(() => { if (my === sayToken) bubble.hidden = true; }, bubbleHoldMs({ wide, terms: hasTerms }));
  }

  /** Прыжок на высоту k от 0 до 1: чем выше нота, тем выше Аккордий. */
  function jump(k) {
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    body.animate?.([{ transform: 'translateY(0) scale(1.04, .94)' }, { transform: `translateY(${-(6 + k * 62)}%) rotate(${k * 8 - 4}deg)`, easing: 'ease-in', offset: 0.45 }, { transform: 'translateY(0) scale(1.05, .93)', offset: 0.88 }, { transform: 'none' }], { duration: 380 + k * 260, easing: 'ease-out' });
  }

  return {
    pose,
    wear,
    jump,
    say,
    clear,
    hide() { clear(); el.hidden = true; },
    show() { el.hidden = false; },
    get talking() { return talking; },
  };
}

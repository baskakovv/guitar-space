// Управление темпом: 🐢 медленнее / крупная цифра с «сердечком»-метрономом / 🐇 быстрее.
import { slower, faster, TEMPO_STEPS } from '../core/tempo.js';

const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * createTempoControl({tempo, onChange(t), compact?}) → {el, get(), set(t), hint(on), destroy()}
 * Сердечко пульсирует в такт `tempo` (CSS-анимация), кнопки двигают по ступеням 40…90.
 */
export function createTempoControl({ tempo, onChange, compact = false }) {
  let t = tempo;
  let locked = false;
  const el = mk('div', compact ? 'tempo-ctl compact' : 'tempo-ctl');
  const down = mk('button', 'tempo-btn tempo-down'); down.setAttribute('aria-label', 'Медленнее'); down.append(mk('span', 'tempo-ico', '🐢'), mk('span', 'tempo-cap', 'Медленнее'));
  const up = mk('button', 'tempo-btn tempo-up'); up.setAttribute('aria-label', 'Быстрее'); up.append(mk('span', 'tempo-ico', '🐇'), mk('span', 'tempo-cap', 'Быстрее'));
  const heart = mk('span', 'tempo-heart', '❤️');
  const num = mk('span', 'tempo-num');
  const mid = mk('div', 'tempo-mid'); mid.append(heart, num);
  el.append(down, mid, up);
  function paint() {
    num.textContent = String(t);
    heart.style.animationDuration = `${(60 / t).toFixed(3)}s`;
    down.disabled = locked || t <= TEMPO_STEPS[0];
    up.disabled = locked || t >= TEMPO_STEPS[TEMPO_STEPS.length - 1];
  }
  const change = (nt) => { if (nt === t) return; t = nt; paint(); onChange?.(t); };
  down.addEventListener('click', () => change(slower(t)));
  up.addEventListener('click', () => change(faster(t)));
  paint();
  return {
    el,
    /** Кнопки 🐢 и 🐇 (для горячих клавиш ← →). */
    down, up,
    get: () => t,
    set(nt) { t = nt; paint(); },
    /** Заблокировать кнопки (идёт прогон). */
    setDisabled(on) { locked = Boolean(on); paint(); },
    /** Подсветить 🐢 (Аккордий предложил помедленнее). */
    hint(on) { down.classList.toggle('hint', Boolean(on)); },
    destroy() { el.remove(); },
  };
}

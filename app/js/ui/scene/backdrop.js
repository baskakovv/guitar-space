// Фон сцены песни оживает от верных нот: зимняя планета оттаивает, на остальных фонах разгораются огоньки. Место Аккордия на сцене.
const THAWED = 'assets/bg/winter-thawed.webp';
const DIM = 'linear-gradient(180deg, rgba(5, 8, 30, .35), rgba(5, 8, 30, .15) 40%, rgba(5, 8, 30, .45))'; // то же затемнение, что у .screen::before
// места огоньков в процентах экрана: верхняя часть, где видна картинка (ниже — дорожка)
const SPARKS = [[58, 12], [72, 30], [66, 21], [80, 15], [55, 33], [76, 37], [62, 38], [88, 12], [69, 10], [83, 27], [57, 24], [93, 22], [74, 22], [64, 30]];

const mk = (cls) => { const e = document.createElement('div'); e.className = cls; return e; };

/** createBackdrop(screenEl) → {warm(k: 0…1), destroy()} */
export function createBackdrop(screenEl) {
  const none = { warm() {}, destroy() {} };
  if (!screenEl) return none;
  if (/bg\/winter\.webp/.test(screenEl.style?.backgroundImage ?? '')) {
    if ([...screenEl.children].some((c) => /lp-bg-fade/.test(c.className))) return none; // «Льдина» уже растопила планету до конца урока
    const layer = mk('sc-thaw');
    layer.style.backgroundImage = `${DIM}, url(${THAWED})`; layer.style.opacity = '0';
    screenEl.prepend(layer);
    return { warm(k) { layer.style.opacity = String(Math.min(1, Math.max(0, k))); }, destroy() { layer.remove(); } };
  }
  const box = mk('sc-sparks');
  const dots = SPARKS.map(([x, y]) => { const d = mk('sc-spark'); d.style.left = `${x}%`; d.style.top = `${y}%`; return d; });
  box.append(...dots); screenEl.prepend(box);
  return { warm(k) { dots.forEach((d, i) => { d.dataset.on = k > i / dots.length ? '1' : '0'; }); }, destroy() { box.remove(); } };
}

/** Аккордий — тот же элемент страницы #akk: на время песни стоит справа от грифа. cat — место в сцене, host — прямоугольник сцены; null — вернуть. */
export function placeAkkordiy(cat, host) {
  const { dataset, style } = document.body;
  if (!cat) { delete dataset.scene; for (const k of ['--akk-x', '--akk-y', '--akk-h']) style.removeProperty(k); return; }
  dataset.scene = 'song';
  style.setProperty('--akk-x', `${Math.round(host.left + cat.x)}px`);
  style.setProperty('--akk-y', `${Math.round(host.top + cat.y)}px`);
  style.setProperty('--akk-h', `${Math.round(cat.h)}px`);
}

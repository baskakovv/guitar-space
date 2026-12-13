// Подсказка над дорожкой песни: кусочек грифа «куда прижать» — ярко ближайшая нота с ладом, бледно следующая.
// Перерисовывается только при смене нот (не каждый кадр). Пусто впереди — гриф гаснет, место остаётся.
import { renderFretboard } from './fretboard.js';
import { hintTargets, hintAt, hintKey } from './fret-hint-logic.js';

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** createFretHint(el, {events, frets}, render?) → {update(beatNow), wait(idx), destroy()} */
export function createFretHint(el, { events, frets }, render = renderFretboard) {
  const fb = render(el, { frets, labels: 'notes', compact: true, namePill: false, neckOnly: true, neckW: 760, marks: [] });
  let shown = null, dead = false;

  function show(t) {
    if (dead) return;
    const k = hintKey(t);
    if (k === shown) return;
    const first = shown === null;
    shown = k;
    const off = !t.now;
    el.classList.toggle('fh-off', off);
    if (off) return; // гаснет со старыми метками; новые нарисуем, когда появятся
    fb.setMarks([...(t.next?.marks ?? []).map((m) => ({ ...m, dim: true })), ...t.now.marks]);
    // смена — мягкое проявление всего слоя меток (метки подсказки не «выпрыгивают», см. song.css)
    if (!first && !calm()) fb.el?.querySelector?.('.fb-marks')?.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
  }

  return {
    update(beatNow) { show(hintTargets(events, beatNow)); },
    wait(idx) { show(hintAt(events, idx)); },
    destroy() { dead = true; fb.destroy?.(); },
  };
}

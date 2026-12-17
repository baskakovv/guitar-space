// Темп песни: 🐢 / крупно «♩ = 56», мелко «80 % от 70» / 🐇 и ползунок. Вызовы те же, что у createTempoControl (упражнения).
import { songTempoRange, stepTempo, tempoPercent } from '../core/song-tempo.js';

const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** createSongTempo({tempo, full, onChange(t)}) → {el, down, up, get(), set(t), setFull(full), range(), setDisabled(on), hint(on), destroy()} */
export function createSongTempo({ tempo, full, onChange }) {
  let t = tempo, whole = full, range = songTempoRange(full, tempo), locked = false, told = tempo;
  const el = mk('div', 'tempo-ctl compact song-tempo');
  const button = (cls, label, ico) => { const b = mk('button', `tempo-btn ${cls}`); b.setAttribute('aria-label', label); b.append(mk('span', 'tempo-ico', ico)); return b; };
  const down = button('tempo-down', 'Медленнее', '🐢'), up = button('tempo-up', 'Быстрее', '🐇');
  const note = mk('span', 'st-note', '♩'), num = mk('span', 'st-num'), pct = mk('div', 'st-pct');
  const big = mk('div', 'st-big'); big.append(note, num);
  const mid = mk('div', 'st-mid'); mid.append(big, pct);
  const slider = mk('input', 'st-range');
  slider.setAttribute('type', 'range'); slider.setAttribute('step', '1'); slider.setAttribute('aria-label', 'Темп');
  el.append(down, mid, up, slider);

  function paint() {
    num.textContent = ` = ${t}`;
    pct.textContent = `${tempoPercent(t, whole)} % от ${whole}`;
    note.style.animationDuration = `${(60 / t).toFixed(3)}s`;
    slider.min = String(range.min); slider.max = String(range.max); slider.value = String(t); // пределы раньше значения: иначе браузер обрежет его по старым
    slider.disabled = locked;
    down.disabled = locked || t <= range.min;
    up.disabled = locked || t >= range.max;
  }
  // ползунок шлёт input на каждый пиксель: цифры — сразу, а реплика кота — когда отпустили
  const tell = () => { if (t === told) return; told = t; onChange?.(t); };
  const go = (nt) => { t = nt; paint(); tell(); };
  down.addEventListener('click', () => go(stepTempo(t, -1, range)));
  up.addEventListener('click', () => go(stepTempo(t, 1, range)));
  slider.addEventListener('input', () => { t = Number(slider.value); paint(); });
  slider.addEventListener('change', () => { t = Number(slider.value); paint(); tell(); });
  paint();
  return {
    el, down, up,
    get: () => t,
    range: () => range,
    set(nt) { t = told = nt; range = { min: Math.min(range.min, nt), max: Math.max(range.max, nt) }; paint(); },
    setFull(f) { whole = f; range = songTempoRange(f, t); paint(); },
    setDisabled(on) { locked = Boolean(on); paint(); },
    /** Подсветить 🐢 (Аккордий предложил помедленнее). */
    hint(on) { down.classList.toggle('hint', Boolean(on)); },
    destroy() { el.remove(); },
  };
}

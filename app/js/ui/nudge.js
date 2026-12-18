// Пальчик-подсказка: ребёнок ничего не нажимает 5 секунд — над главной кнопкой экрана ([data-main]) качается 👆.
// Касание или клавиша прячет пальчик и заводит часы заново. Главную кнопку помечают атрибутом data-main.

/** Кнопку можно нажать: не спрятана (ни сама, ни родители), не выключена и занимает место на экране. */
const live = (el) => {
  for (let e = el; e; e = e.parentElement) if (e.hidden) return false;
  if (el.disabled) return false;
  const r = el.getBoundingClientRect?.();
  return Boolean(r && r.width > 0 && r.height > 0);
};
/** Первая живая из кандидатов или null. */
export function pickMain(list) { for (const el of list) if (live(el)) return el; return null; }

/** Где стоит кончик пальца: над серединой кнопки; если сверху мало места — под ней. */
export function nudgePos(r) {
  const left = Math.round(r.left + r.width / 2);
  return r.top < 90 ? { left, top: Math.round(r.top + r.height), below: true } : { left, top: Math.round(r.top), below: false };
}

function mains(root) {
  if (typeof root.querySelectorAll === 'function') { try { return [...root.querySelectorAll('[data-main]')]; } catch { /* простой DOM в тестах */ } }
  const out = [], walk = (e) => { for (const c of e.children ?? []) { if (typeof c !== 'object') continue; if (c.getAttribute?.('data-main') != null) out.push(c); walk(c); } };
  walk(root); return out;
}

/** root — где искать главную кнопку и куда ставить пальчик; idleMs — сколько ждать касания. → {destroy()} */
export function createNudge({ root, idleMs = 5000 }) {
  const finger = document.createElement('div');
  finger.className = 'nudge'; finger.hidden = true; finger.textContent = '👆'; finger.setAttribute('aria-hidden', 'true');
  root.append(finger);
  let timer = 0, watch = 0;
  const hide = () => { finger.hidden = true; clearInterval(watch); watch = 0; };
  const place = () => {
    if (document.body?.dataset?.run === '1') { finger.hidden = true; return; } // идёт игра: руки на гитаре, «Дальше» и «Стоп» не подсказываем
    const el = pickMain(mains(root));
    if (!el) { finger.hidden = true; return; }
    const p = nudgePos(el.getBoundingClientRect());
    finger.style.left = `${p.left}px`; finger.style.top = `${p.top}px`;
    finger.classList.toggle('below', p.below);
    finger.hidden = false;
  };
  const arm = () => { clearTimeout(timer); hide(); timer = setTimeout(() => { place(); watch = setInterval(place, 400); }, idleMs); };
  const poke = () => arm();
  root.addEventListener('pointerdown', poke, true);
  globalThis.addEventListener?.('keydown', poke, true);
  arm();
  return { destroy() { clearTimeout(timer); hide(); root.removeEventListener?.('pointerdown', poke, true); globalThis.removeEventListener?.('keydown', poke, true); finger.remove(); } };
}

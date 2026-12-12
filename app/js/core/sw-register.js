// Регистрация service worker и баннер обновления.
// На localhost SW выключен (чтобы не отдавал старые файлы при разработке), кроме ?sw=1.
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function shouldRegister(loc) {
  if (!LOCAL.has(loc.hostname)) return true;
  return new URLSearchParams(loc.search).get('sw') === '1';
}

async function cleanup() {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    for (const r of regs || []) await r.unregister();
    for (const k of await (globalThis.caches?.keys?.() ?? [])) if (k.startsWith('akkordiy-')) await caches.delete(k);
  } catch (e) { console.warn('sw cleanup', e); }
}

const CSS = `#sw-update{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:90;min-height:72px;padding:0 32px;
max-width:calc(100vw - 32px);border:0;border-radius:24px;font-weight:800;font-size:26px;line-height:1.1;font-family:inherit;
color:#0b1030;cursor:pointer;background:linear-gradient(180deg,#ffe27a,#ffb21e);box-shadow:0 6px 0 rgba(0,0,0,.35);display:none}
#sw-update.show{display:block}#sw-update:active{transform:translateX(-50%) translateY(4px)}#sw-update:disabled{opacity:.6}`;

function makeBanner(doc, onTap) {
  const st = doc.createElement('style'); st.textContent = CSS; doc.head.append(st);
  const b = doc.createElement('button');
  b.id = 'sw-update'; b.type = 'button'; b.textContent = 'Есть обновление — нажми, чтобы обновить';
  b.onclick = onTap; doc.body.append(b);
  return b;
}

export async function initSw({ loc = location, nav = navigator, doc = document, reload = () => location.reload(), timers = { setTimeout }, observe = (body, fn) => new MutationObserver(fn).observe(body, { attributes: true, attributeFilter: ['data-screen'] }) } = {}) {
  if (!('serviceWorker' in nav)) return;
  if (!shouldRegister(loc)) { await cleanup(); return; }
  const sw = nav.serviceWorker;
  let waiting = null;
  const banner = makeBanner(doc, () => {
    banner.disabled = true;
    waiting?.postMessage({ type: 'SKIP_WAITING' });
    // если перезапуск не случился, кнопка снова доступна
    timers.setTimeout(() => { banner.disabled = false; }, 5000);
  });
  // Баннер только на главном экране: урок не прерываем.
  const refresh = () => banner.classList.toggle('show', !!waiting && doc.body.dataset.screen === 'home');
  observe(doc.body, refresh);
  let reloading = false;
  const hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return; // первая установка: перезагрузка не нужна
    reloading = true; reload();
  });
  const reg = await sw.register('sw.js', { updateViaCache: 'none' });
  const setWaiting = (w) => {
    waiting = w; refresh();
    w.addEventListener('statechange', () => { if (w.state === 'redundant' && waiting === w) { waiting = null; banner.disabled = false; refresh(); } });
  };
  const watch = (w) => w.addEventListener('statechange', () => {
    if (w.state === 'installed' && sw.controller) setWaiting(w);
  });
  if (reg.waiting && sw.controller) setWaiting(reg.waiting);
  if (reg.installing) watch(reg.installing);
  reg.addEventListener('updatefound', () => reg.installing && watch(reg.installing));
  // проверяем обновление при возврате в приложение
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) reg.update().catch(() => {}); });
}

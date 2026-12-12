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
border:0;border-radius:24px;font:800 26px/1.1 inherit;font-family:inherit;color:#0b1030;cursor:pointer;
background:linear-gradient(180deg,#ffe27a,#ffb21e);box-shadow:0 6px 0 rgba(0,0,0,.35);display:none}
#sw-update.show{display:block}#sw-update:active{transform:translateX(-50%) translateY(4px)}`;

function makeBanner(onTap) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const b = document.createElement('button');
  b.id = 'sw-update'; b.type = 'button'; b.textContent = 'Есть обновление — нажми, чтобы обновить';
  b.onclick = onTap; document.body.append(b);
  return b;
}

export async function initSw({ loc = location, nav = navigator } = {}) {
  if (!('serviceWorker' in nav)) return;
  if (!shouldRegister(loc)) { await cleanup(); return; }
  let waiting = null;
  const banner = makeBanner(() => {
    banner.disabled = true;
    waiting?.postMessage({ type: 'SKIP_WAITING' });
  });
  // Баннер только на главном экране: урок не прерываем.
  const refresh = () => banner.classList.toggle('show', !!waiting && document.body.dataset.screen === 'home');
  new MutationObserver(refresh).observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
  let reloading = false;
  const hadController = !!nav.serviceWorker.controller;
  nav.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return; // первая установка: перезагрузка не нужна
    reloading = true; location.reload();
  });
  const reg = await nav.serviceWorker.register('sw.js');
  const watch = (w) => w.addEventListener('statechange', () => {
    if (w.state === 'installed' && nav.serviceWorker.controller) { waiting = w; refresh(); }
  });
  if (reg.waiting && nav.serviceWorker.controller) { waiting = reg.waiting; refresh(); }
  if (reg.installing) watch(reg.installing);
  reg.addEventListener('updatefound', () => reg.installing && watch(reg.installing));
  // проверяем обновление при возврате в приложение
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
}

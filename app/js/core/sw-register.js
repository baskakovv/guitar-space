// Регистрация service worker и баннер обновления.
// На localhost SW выключен (чтобы не отдавал старые файлы при разработке), кроме ?sw=1.
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const CHECK_EVERY_MS = 30 * 60 * 1000; // экран больше не гаснет (wake lock), возврата из фона может не быть — проверяем сами
const CHECK_GAP_MS = 5 * 60 * 1000; // на главный экран заходят часто: сайт спрашиваем не чаще раза в 5 минут

// Управление обновлением для кнопки в папиной панели; null — service worker не зарегистрирован (localhost, нет поддержки)
let ctl = null;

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

export async function initSw({ loc = location, nav = navigator, doc = document, reload = () => location.reload(), now = () => Date.now(), timers = { setTimeout: (f, ms) => setTimeout(f, ms), setInterval: (f, ms) => setInterval(f, ms) }, observe = (body, fn) => new MutationObserver(fn).observe(body, { attributes: true, attributeFilter: ['data-screen'] }) } = {}) {
  ctl = null;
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
  let reg = null, checkedAt = now();
  const check = () => { checkedAt = now(); reg?.update().catch(() => {}); };
  observe(doc.body, () => {
    refresh();
    if (doc.body.dataset.screen === 'home' && now() - checkedAt >= CHECK_GAP_MS) check(); // вернулись на главный — заодно проверим
  });
  let reloading = false;
  const reloadOnce = () => { if (reloading) return; reloading = true; reload(); };
  const hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (!hadController) return; // первая установка: перезагрузка не нужна
    reloadOnce();
  });
  reg = await sw.register('sw.js', { updateViaCache: 'none' });
  checkedAt = now(); // регистрация сама сверила sw.js с сайтом
  const found = new Set(); // ждущие updatefound (кнопка «Проверить обновление»)
  const setWaiting = (w) => {
    waiting = w; refresh();
    w.addEventListener('statechange', () => {
      if ((w.state === 'redundant' || w.state === 'activated') && waiting === w) { waiting = null; banner.disabled = false; refresh(); }
    });
  };
  const watch = (w) => w.addEventListener('statechange', () => {
    if (w.state === 'installed' && sw.controller) setWaiting(w);
  });
  if (reg.waiting && sw.controller) setWaiting(reg.waiting);
  if (reg.installing) watch(reg.installing);
  reg.addEventListener('updatefound', () => { if (reg.installing) { watch(reg.installing); found.forEach((f) => f(reg.installing)); } });
  // проверяем обновление при возврате в приложение и раз в полчаса, пока оно открыто
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) check(); });
  timers.setInterval?.(() => { if (now() - checkedAt >= CHECK_EVERY_MS - 1000) check(); }, CHECK_EVERY_MS);
  ctl = {
    reg, found,
    waiting: () => waiting,
    // папа сам нажал «обновить»: перезапуск, как только новая версия встала (смена контроллера бывает не всегда — первая установка)
    apply(w) {
      const x = w ?? waiting;
      if (!x) return;
      x.addEventListener('statechange', () => { if (x.state === 'activated') reloadOnce(); });
      x.postMessage({ type: 'SKIP_WAITING' });
    },
    reload: reloadOnce,
  };
}

/**
 * Кнопка «🔄 Проверить обновление»: спросить сайт, скачать новую версию и перезапуститься.
 * → 'applying' (скачано, сейчас перезапуск) | 'latest' | 'failed' (установка упала: файл не скачался) | 'timeout' | 'offline' | 'nosw'.
 */
export async function updateNow({ settleMs = 3000, timeoutMs = 3 * 60 * 1000 } = {}) {
  const c = ctl;
  if (!c) return 'nosw';
  if (c.waiting()) { c.apply(); return 'applying'; }
  let onFound = null;
  const appeared = new Promise((r) => { onFound = r; c.found.add(r); });
  try {
    try { await c.reg.update(); } catch { return 'offline'; }
    // новая версия: воркер ставится сейчас (installing), уже встал (waiting) или появится чуть позже (updatefound)
    const w = c.reg.waiting ?? c.reg.installing ?? await Promise.race([appeared, new Promise((r) => setTimeout(() => r(null), settleMs))]);
    if (!w) return 'latest';
    const st = await new Promise((resolve) => {
      const t = setTimeout(() => resolve('timeout'), timeoutMs);
      const look = () => {
        if (w.state === 'installed' || w.state === 'activating' || w.state === 'activated') { clearTimeout(t); resolve('ok'); }
        else if (w.state === 'redundant') { clearTimeout(t); resolve('failed'); }
      };
      w.addEventListener('statechange', look);
      look();
    });
    if (st !== 'ok') return st;
    if (w.state === 'installed') c.apply(w); else c.reload(); // без прежнего контроллера новая версия встаёт сама
    return 'applying';
  } finally { c.found.delete(onFound); }
}

/** «🧹 Обновить начисто»: снять service worker и кэш приложения, загрузить всё с сайта заново. Прогресс и альбом не трогаем. */
export async function hardRefresh({ reload = () => location.reload() } = {}) {
  await cleanup();
  reload();
}

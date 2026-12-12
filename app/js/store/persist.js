// Постоянное хранилище: без него Android Chrome может стереть прогресс, записи альбома и офлайн-кэш при нехватке места.
// persist() просим на первом жесте пользователя (Chrome молча разрешает установленным или «вовлечённым» PWA).

/** Попросить постоянное хранилище. true — получено, false — нет или недоступно. */
export async function requestPersist(nav = globalThis.navigator) {
  try {
    if (!nav?.storage?.persist) return false;
    if (await nav.storage.persisted?.()) return true;
    return Boolean(await nav.storage.persist());
  } catch { return false; }
}

/** Один раз, на первом касании или клавише. Возвращает функцию отмены. */
export function installPersistOnGesture(doc = globalThis.document, nav = globalThis.navigator) {
  if (typeof doc?.addEventListener !== 'function') return () => {};
  let done = false;
  const off = () => { for (const t of ['pointerdown', 'keydown', 'touchstart']) doc.removeEventListener?.(t, go, true); };
  function go() { if (done) return; done = true; off(); requestPersist(nav); }
  for (const t of ['pointerdown', 'keydown', 'touchstart']) doc.addEventListener(t, go, true);
  return off;
}

/** Текст для папиной панели. */
export async function storageText(nav = globalThis.navigator) {
  try {
    if (!nav?.storage?.persisted) return 'Хранилище: неизвестно (браузер не сообщает)';
    return (await nav.storage.persisted()) ? 'Хранилище: постоянное' : 'Хранилище: может очиститься';
  } catch { return 'Хранилище: неизвестно'; }
}

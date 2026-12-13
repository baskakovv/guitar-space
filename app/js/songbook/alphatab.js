// alphaTab 1.9.0 (MPL-2.0, app/vendor/alphatab): читает Guitar Pro 3–8 и MusicXML. Грузится только на экране песенника.
const DEFAULT_URL = new URL('../../vendor/alphatab/alphaTab.core.min.mjs', import.meta.url).href;
const loading = new Map();

/** Модуль alphaTab; один промис на адрес. Неудачная загрузка забывается — следующий вызов попробует снова. */
export function loadAlphaTab(url = DEFAULT_URL) {
  let p = loading.get(url);
  if (!p) {
    p = import(url);
    loading.set(url, p);
    p.catch(() => { if (loading.get(url) === p) loading.delete(url); });
  }
  return p;
}

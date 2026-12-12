// Хранилище прогресса для приложения: get/update с немедленным сохранением.
import { load, save, emptyState } from './progress.js';

export function makeProgress(storage = globalThis.localStorage) {
  let state;
  try { state = load(storage); } catch { state = emptyState(); }
  return {
    get: () => state,
    update(fn) {
      let next;
      try { next = fn(state); } catch (e) {
        console.warn('Не удалось обновить прогресс', e); // состояние остаётся прежним
        return;
      }
      state = next;
      try { save(state, storage); } catch (e) {
        console.warn('Не удалось сохранить прогресс', e); // в памяти новое, игра продолжается
      }
    },
  };
}

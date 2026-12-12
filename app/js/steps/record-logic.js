// Шаг record: чистая часть (формат записи, таймер с паузой).
const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
/** Первый формат, который умеет браузер (isSupported = MediaRecorder.isTypeSupported); '' — пусть выберет сам. */
export function pickMime(isSupported) {
  return MIMES.find((m) => { try { return isSupported(m); } catch { return false; } }) ?? '';
}
/** Таймер записи: tick(dtMs) прибавляет время, пауза (карточка «нажми — объясню») время не считает, останов по seconds. */
export function createRecTimer({ seconds }) {
  let ms = 0, paused = false;
  const cap = seconds * 1000;
  return {
    tick(dt) { if (!paused) ms = Math.min(cap, ms + dt); },
    pause() { paused = true; },
    resume() { paused = false; },
    reset() { ms = 0; paused = false; },
    elapsedSec: () => Math.floor(ms / 1000),
    leftSec: () => Math.max(0, Math.ceil((cap - ms) / 1000)),
    done: () => ms >= cap,
    paused: () => paused,
  };
}

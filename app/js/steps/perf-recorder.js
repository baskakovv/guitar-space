// Запись выступления для альбома: MediaRecorder на потоке микрофона на время прогона «Выступление».
// Ничего не бросает наружу: без потока, без MediaRecorder или при ошибке рекордера stop() отдаёт null, а выступление идёт как обычно.
import { pickMime } from './record-logic.js';

const MIN_SEC = 1;

/** → {ok, start(), stop(): Promise<{blob, seconds}|null>, cancel()}. ok=false — нечем писать (тогда методы ничего не делают). */
export function createPerfRecorder({ stream, MediaRecorderCtor = globalThis.MediaRecorder, now = () => performance.now() } = {}) {
  const ok = Boolean(stream && typeof MediaRecorderCtor === 'function');
  let rec = null, chunks = [], t0 = 0, cancelled = false, stopP = null;
  const warn = (e) => console.warn('perf-recorder', e);

  function start() {
    if (!ok || rec) return;
    try {
      const mime = pickMime((m) => MediaRecorderCtor.isTypeSupported?.(m));
      rec = new MediaRecorderCtor(stream, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (e) => { if (e?.data?.size) chunks.push(e.data); };
      rec.start();
      t0 = now();
    } catch (e) { warn(e); rec = null; }
  }

  function halt() {
    return new Promise((resolve) => {
      if (!rec) return resolve();
      rec.onstop = () => resolve();
      rec.onerror = () => resolve();
      try { if (rec.state !== 'inactive') rec.stop(); else resolve(); } catch (e) { warn(e); resolve(); }
    });
  }

  async function stop() {
    if (!ok || !rec || cancelled) return null;
    const sec = (now() - t0) / 1000;
    stopP ??= halt();
    await stopP;
    if (cancelled || sec < MIN_SEC || !chunks.length) return null;
    return { blob: new Blob(chunks, { type: chunks[0].type || rec.mimeType || 'audio/webm' }), seconds: Math.round(sec) };
  }

  function cancel() {
    if (cancelled) return;
    cancelled = true;
    if (rec) { stopP ??= halt(); }
    chunks = [];
  }

  return { ok, start, stop, cancel };
}

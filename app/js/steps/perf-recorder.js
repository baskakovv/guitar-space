// Запись выступления для альбома: MediaRecorder на потоке микрофона на время прогона «Выступление».
// Ничего не бросает наружу: без потока, без MediaRecorder или при ошибке рекордера stop() отдаёт null, а выступление идёт как обычно.
import { pickMime } from './record-logic.js';

const MIN_SEC = 1;
const TIMESLICE_MS = 1000; // куски по секунде: звук копится по ходу, даже если последний onstop потеряется
const STOP_WATCHDOG_MS = 3000; // у части Android onstop не приходит (как в record.js): дальше идём сами

/** → {ok, start(), stop(): Promise<{blob, seconds}|null>, cancel()}. ok=false — нечем писать (тогда методы ничего не делают). */
export function createPerfRecorder({ stream, MediaRecorderCtor = globalThis.MediaRecorder, now = () => performance.now(), stopWatchdogMs = STOP_WATCHDOG_MS } = {}) {
  const ok = Boolean(stream && typeof MediaRecorderCtor === 'function');
  let rec = null, chunks = [], t0 = 0, cancelled = false, stopP = null;
  const warn = (e) => console.warn('perf-recorder', e);

  function start() {
    if (!ok || rec) return;
    try {
      const mime = pickMime((m) => MediaRecorderCtor.isTypeSupported?.(m));
      rec = new MediaRecorderCtor(stream, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (e) => { if (e?.data?.size) chunks.push(e.data); };
      rec.start(TIMESLICE_MS);
      t0 = now();
    } catch (e) { warn(e); rec = null; }
  }

  function halt() {
    return new Promise((resolve) => {
      if (!rec) return resolve();
      const wd = setTimeout(resolve, stopWatchdogMs);
      const done = () => { clearTimeout(wd); resolve(); };
      rec.onstop = done;
      rec.onerror = done;
      try { if (rec.state !== 'inactive') rec.stop(); else done(); } catch (e) { warn(e); done(); }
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

/**
 * Запись выступления на время одного прогона. source — {stream, release} из getStream (или null без микрофона).
 * onCancel — ui.onCancel шага: уход со шага посреди выступления (🏠, «◀ Назад», «🔁 Ещё раз» плеера) гасит рекордер
 * и отпускает поток, иначе MediaRecorder писал бы до закрытия приложения.
 * → {ok, finish(keep): Promise<{blob, seconds}|null>}; keep=false — прогон прерван, запись выбрасывается.
 */
export function startPerfTake({ source, onCancel, create = createPerfRecorder }) {
  const rec = create({ stream: source?.stream ?? null });
  let closed = false;
  const close = () => { if (closed) return; closed = true; try { source?.release?.(); } catch (e) { console.warn('perf-recorder release', e); } };
  onCancel?.(() => { if (closed) return; rec.cancel(); close(); });
  rec.start();
  return {
    ok: rec.ok,
    async finish(keep) {
      if (closed) return null;
      if (!keep) { rec.cancel(); close(); return null; }
      const take = await rec.stop();
      close();
      return take;
    },
  };
}

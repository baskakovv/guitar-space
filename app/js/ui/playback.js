// Проигрывание записи альбома. Звук идёт через мастер-шину приложения (она же опора подавителя эха): так он попадает в AEC-опору,
// а `?silent=1` соблюдается централизованно (усиление 0). Без Web Audio (тесты, старые браузеры) — обычный <audio> с muted.
/** onstop вызывается всегда, когда загруженную запись останавливают через stop() (после onpause/onended обработчики сняты, поэтому ему доверяем освобождение ресурсов). */
export function createPlayback(app, { onplay, onpause, onend, onstop } = {}) {
  let el = null, url = null, nodes = null;
  const ctx = app?.audio?.ctx;
  const api = {
    /** Подготовить blob (останавливает прежний). */
    load(blob) {
      api.stop();
      url = URL.createObjectURL(blob);
      el = new Audio(url);
      el.onplay = () => onplay?.();
      el.onpause = () => onpause?.();
      el.onended = () => onend?.();
      if (ctx?.createMediaElementSource) {
        try {
          const src = ctx.createMediaElementSource(el), gain = ctx.createGain();
          gain.gain.value = app.silent ? 0 : 1;
          src.connect(gain); gain.connect(app.audio.master ?? ctx.destination);
          nodes = [src, gain];
        } catch (e) { console.warn('playback bus', e); el.muted = Boolean(app.silent); }
      } else el.muted = Boolean(app.silent);
      return api;
    },
    async play() { if (!el) return; try { await ctx?.resume?.(); } catch { /* ignore */ } await el.play(); },
    pause() { el?.pause(); },
    get paused() { return !el || el.paused; },
    get currentSec() { return el?.currentTime ?? 0; },
    stop() {
      const had = Boolean(el);
      if (el) { el.onplay = el.onpause = el.onended = null; el.pause(); el.src = ''; el = null; }
      nodes?.forEach((n) => { try { n.disconnect(); } catch { /* ignore */ } }); nodes = null;
      if (url) { URL.revokeObjectURL(url); url = null; }
      if (had) onstop?.();
    },
  };
  return api;
}

// Экран не гаснет, пока Аккордий открыт и им пользуются (Screen Wake Lock API, Chrome на Android).
// Браузер сам снимает запрет, когда вкладка уходит в фон, — при возврате берём заново.
// Если 15 минут никто не трогает экран и не нажимает клавиши (педаль) — отпускаем, чтобы забытый планшет уснул;
// первое касание снова включает запрет.
export const IDLE_MS = 15 * 60 * 1000;

export function keepAwake({
  nav = globalThis.navigator,
  doc = globalThis.document,
  idleMs = IDLE_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
} = {}) {
  let lock = null, pending = null, idle = false, timer = null;
  const supported = Boolean(nav?.wakeLock?.request);

  async function acquire() {
    if (!supported || lock || pending || idle || doc.visibilityState !== 'visible') return;
    pending = nav.wakeLock.request('screen')
      .then((l) => {
        lock = l;
        l.addEventListener?.('release', () => { if (lock === l) lock = null; });
      })
      .catch(() => { lock = null; }) // нет разрешения / батарея на исходе — просто живём без запрета
      .finally(() => { pending = null; });
    await pending;
  }

  function release() {
    const l = lock;
    lock = null;
    l?.release?.().catch?.(() => {});
  }

  function activity() {
    if (timer != null) clearTimer(timer);
    timer = setTimer(() => { timer = null; idle = true; release(); }, idleMs);
    if (idle) idle = false;
    acquire();
  }

  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') activity(); });
  doc.addEventListener('pointerdown', activity, { passive: true });
  doc.addEventListener('keydown', activity);
  activity();

  return {
    get active() { return lock != null; },
    get supported() { return supported; },
  };
}

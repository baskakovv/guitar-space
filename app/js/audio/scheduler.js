// Планировщик с упреждением: тик 25 мс, окно 0,1 с.
export function beatTimes(startTime, tempo, beats) {
  const spb = 60 / tempo;
  return beats.map((b) => startTime + b * spb);
}

const TICK_MS = 25;
const WINDOW_SEC = 0.1;

export function createTransport(ctx, { tempo }) {
  let timer = null;
  let startTime = 0;
  let queue = [];
  let idx = 0;

  function beatToTime(beat) { return startTime + beat * 60 / tempo; }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    queue = [];
    idx = 0;
  }

  function pump() {
    const horizon = ctx.currentTime + WINDOW_SEC;
    while (idx < queue.length && queue[idx].when < horizon) {
      const { item, when } = queue[idx++];
      try { item.play(Math.max(when, ctx.currentTime)); } catch (e) { console.warn('transport item failed', e); }
    }
    if (idx >= queue.length) stop();
  }

  function start(items, leadSec = 0.3) {
    stop();
    startTime = ctx.currentTime + leadSec;
    const sorted = [...items].sort((a, b) => a.beat - b.beat);
    const times = beatTimes(startTime, tempo, sorted.map((i) => i.beat));
    queue = sorted.map((item, i) => ({ item, when: times[i] }));
    idx = 0;
    timer = setInterval(pump, TICK_MS);
    pump();
    return { startTime };
  }

  return { start, stop, beatToTime, now: () => ctx.currentTime };
}

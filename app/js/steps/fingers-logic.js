// «Свой палец — свой лад»: логика упражнений «Якорь» и «Лесенка» (чистые функции, без DOM и звука).
// Микрофон не видит пальцы, поэтому «Якорь» ловит то, что одним пальцем не сыграть:
// щипок до → ре без щипка (палец 3 «стучит») → снова до без щипка (палец 1 всё время стоит).
// Одним пальцем на возврате прозвучит открытая струна, скольжение (до-диез) или новый щипок.
/** Та же нота: точно или октавой выше/ниже (ошибка определения высоты на одном кадре). */
const same = (a, b) => a != null && b != null && (a === b || Math.abs(a - b) === 12);

/**
 * createAnchor({low, high, open, soft}) — midi нот пальца 1, пальца 3 и открытой струны этой пары.
 * level(rms, tMs) — громкость каждого кадра (ловит щипки и тишину), note(midi, tMs) — высота кадра.
 * «Звук пропал» — больше gapFrames кадров подряд без высоты (считаем кадры, а не мс: тик микрофона 30 мс и заминки планшета).
 * Новый щипок посреди якоря — скачок громкости не слабее pluckShare от пика первого щипка: стук пальцем 3 и снятие
 * пальца по затихшей струне тоже дают скачок над хвостом, но заметно тише настоящего щипка.
 * Ответы: null | {kind:'start'|'up'|'done'} | {kind:'broken', reason:'pluck'|'open'|'other'|'gap'}.
 * soft — запасной вариант: возврат к нижней ноте новым щипком не позже softMs после «стука» засчитывается.
 */
export function createAnchor({
  low, high, open, soft = false, pluckRatio = 1.8, pluckShare = 0.5, minRms = 0.004,
  gapFrames = 4, otherMs = 60, holdMs = 60, idleMs = 4000, startMs = 150, softMs = 600,
} = {}) {
  // щипок — скачок громкости над минимумом трёх прошлых кадров (затухание и «стук» пальцем такого скачка не дают)
  const recent = [];
  let lastHit = -Infinity;
  function onset(rms, tMs) {
    const ref = recent.length ? Math.min(...recent) : rms;
    recent.push(rms); if (recent.length > 3) recent.shift();
    if (!(rms > minRms && rms > ref * pluckRatio && tMs - lastHit >= 120)) return false;
    lastHit = tMs;
    return true;
  }
  let stage = 'idle', pluckAt = -Infinity, quiet = 0, stageAt = 0, upAt = -Infinity;
  let peak = 0; // пик громкости первого щипка попытки (атака — до startMs после него)
  let cand = null; // нота, которая сменила текущую: {what:'next'|'open'|'other', midi, since}
  const reset = () => { stage = 'idle'; cand = null; };
  const broken = (reason) => { reset(); return { kind: 'broken', reason }; };

  return {
    stage: () => stage,
    level(rms, tMs) {
      const hit = onset(rms, tMs);
      quiet += 1; // кадров с последней высоты, включая этот (его высота придёт следом, в note)
      if (stage === 'idle') {
        if (hit) { pluckAt = tMs; peak = rms; } else if (tMs - pluckAt <= startMs) peak = Math.max(peak, rms);
        return null;
      }
      if (stage === 'low' && tMs - pluckAt <= startMs) peak = Math.max(peak, rms); // атака ещё растёт
      else if (hit && rms >= peak * pluckShare) {
        pluckAt = tMs;
        if (soft && stage === 'high' && tMs - upAt <= softMs) return null;
        return broken('pluck');
      }
      if (quiet - 1 > gapFrames) return broken('gap');
      if (stage === 'low' && tMs - stageAt > idleMs) reset();
      return null;
    },
    note(midi, tMs) {
      if (stage === 'idle') {
        if (!same(midi, low) || tMs - pluckAt > startMs) return null;
        stage = 'low'; stageAt = tMs; quiet = 0; cand = null;
        return { kind: 'start' };
      }
      quiet = 0;
      const cur = stage === 'low' ? low : high, next = stage === 'low' ? high : low;
      if (same(midi, cur)) { cand = null; return null; }
      const what = same(midi, next) ? 'next' : same(midi, open) ? 'open' : 'other';
      if (!cand || cand.what !== what || (what === 'other' && cand.midi !== midi)) cand = { what, midi, since: tMs };
      if (tMs - cand.since < (what === 'next' ? holdMs : otherMs)) return null;
      if (what !== 'next') return broken(what);
      cand = null;
      if (stage === 'low') { stage = 'high'; stageAt = tMs; upAt = tMs; return { kind: 'up' }; }
      reset(); pluckAt = -Infinity; // щипок, которым (в soft) вернулись к до, не начинает новый якорь
      return { kind: 'done' };
    },
  };
}

/**
 * createLadder({midis, rounds}) — «Лесенка»: ноты по порядку (лады 1-2-3 пальцами 1-2-3), круг за кругом.
 * feed(midi) щипка → 'step' | 'run' (круг пройден) | 'wrong' (с начала) | null (повтор той же ноты).
 */
export function createLadder({ midis, rounds }) {
  let i = 0, runs = 0, last = null;
  return {
    feed(midi) {
      if (same(midi, last)) return null;
      last = midi;
      if (same(midi, midis[i])) {
        i += 1;
        if (i < midis.length) return 'step';
        i = 0; runs += 1;
        return 'run';
      }
      if (same(midi, midis[0])) { i = 1; return 'step'; }
      i = 0;
      return 'wrong';
    },
    index: () => i,
    runs: () => runs,
    done: () => runs >= rounds,
  };
}

/** Оценка упражнения 0..1: всё честно — 1, попытка — не меньше 0.3 (одна звезда), не пробовал — null. */
export function drillScore(done, need, tried) {
  if (done >= need) return 1;
  return tried ? Math.max(0.3, (0.8 * done) / need) : null;
}

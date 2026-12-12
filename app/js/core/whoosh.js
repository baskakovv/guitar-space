// «Вжух» — мягкий космический шорох (шум с плывущим резонансом). Широкий спектр звука за одну секунду даёт
// подавителю эха выучить комнату на всех частотах сразу: голос и ноты возбуждают только свои гармоники.
// Чистая функция: тот же сигнал в браузере (synth.whoosh) и в тестах.

/** @returns {Float32Array} моно-сигнал длиной dur·sr */
export function renderWhoosh(sr, { dur = 0.9, gain = 0.06, seed = 1 } = {}) {
  const n = Math.round(dur * sr);
  const out = new Float32Array(n);
  let s = seed >>> 0 || 1;
  const rnd = () => { // xorshift32 → равномерный [−1, 1)
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 2147483648 - 1;
  };
  let b0 = 0, b1 = 0, b2 = 0; // «розовый» шум (Paul Kellet, упрощённо)
  let y1 = 0, y2 = 0;
  const att = 0.18 * n, rel = 0.55 * n;
  for (let i = 0; i < n; i++) {
    const w = rnd();
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    const pink = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    const x = i / n;
    const fc = 350 * Math.pow(18, Math.sin(Math.PI * x)); // 350 Гц → 6,3 кГц → 350 Гц
    const R = 0.9, th = (2 * Math.PI * Math.min(fc, 0.45 * sr)) / sr;
    const y = (1 - R) * pink + 2 * R * Math.cos(th) * y1 - R * R * y2;
    y2 = y1; y1 = y;
    const env = Math.min(1, i / att) * Math.min(1, (n - i) / rel);
    out[i] = gain * env * (0.55 * pink + 4 * y);
  }
  return out;
}

// Определение высоты тона (YIN). Алгоритм и параметры перенесены из app/mic-test/index.html.
export function detectPitch(buf, sampleRate, opts = {}) {
  const { minFreq = 60, maxFreq = 1200, threshold = 0.12 } = opts;
  const n = buf.length;
  const tauMin = Math.floor(sampleRate / maxFreq);
  const tauMax = Math.min(Math.floor(sampleRate / minFreq), Math.floor(n / 2));
  const d = new Float32Array(tauMax + 2);
  const W = n - tauMax;
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
    d[tau] = s;
  }
  // кумулятивная нормированная разность
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    run += d[tau];
    d[tau] = run ? (d[tau] * tau) / run : 1;
  }
  let tau = -1;
  for (let t = Math.max(tauMin, 1); t <= tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;
  // параболическая интерполяция
  const a = tau > 1 ? d[tau - 1] : d[tau];
  const b = d[tau];
  const c = tau + 1 <= tauMax ? d[tau + 1] : d[tau];
  const denom = a + c - 2 * b;
  const shift = denom ? (a - c) / (2 * denom) : 0;
  return { freq: sampleRate / (tau + shift), clarity: 1 - b };
}

export function rms(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return buf.length ? Math.sqrt(s / buf.length) : 0;
}

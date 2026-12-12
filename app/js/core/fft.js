// Быстрое преобразование Фурье для вещественного сигнала длины n (степень двойки).
// Чистый модуль без Web Audio: его используют AEC в AudioWorklet, оценка задержки и тесты.
// Прямое БПФ не нормировано: X[k] = Σ x[m]·e^(−2πi·mk/n); обратное делит на n.
// Спектр хранится как два массива re/im длины n/2+1 (бины 0..n/2). Все буферы выделяются один раз.

export function createRealFFT(n) {
  if (!(n >= 4) || (n & (n - 1)) !== 0) throw new RangeError(`Длина БПФ должна быть степенью двойки ≥ 4: ${n}`);
  const h = n >> 1; // комплексное БПФ половинной длины
  const re = new Float64Array(h);
  const im = new Float64Array(h);
  const rev = new Uint32Array(h);
  const bits = Math.round(Math.log2(h));
  for (let i = 0; i < h; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    rev[i] = r;
  }
  const q = Math.max(1, h >> 1);
  const cosT = new Float64Array(q);
  const sinT = new Float64Array(q);
  for (let t = 0; t < q; t++) { cosT[t] = Math.cos((2 * Math.PI * t) / h); sinT[t] = Math.sin((2 * Math.PI * t) / h); }
  // поворотные множители для «расщепления» вещественного спектра: W^k = e^(−2πik/n)
  const wr = new Float64Array(h + 1);
  const wi = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) { wr[k] = Math.cos((2 * Math.PI * k) / n); wi[k] = -Math.sin((2 * Math.PI * k) / n); }

  function butterflies(sign) { // sign −1: прямое, +1: обратное
    for (let size = 2; size <= h; size <<= 1) {
      const half = size >> 1;
      const step = h / size;
      for (let start = 0; start < h; start += size) {
        for (let j = 0, t = 0; j < half; j++, t += step) {
          const c = cosT[t], s = sign * sinT[t];
          const a = start + j, b = a + half;
          const xr = re[b] * c - im[b] * s;
          const xi = re[b] * s + im[b] * c;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }

  /** x (длина n, с позиции xOff) → outRe/outIm (бины 0..n/2, с позиции off). */
  function forward(x, outRe, outIm, off = 0, xOff = 0) {
    for (let k = 0; k < h; k++) { const r = rev[k]; re[r] = x[xOff + 2 * k]; im[r] = x[xOff + 2 * k + 1]; }
    butterflies(-1);
    outRe[off] = re[0] + im[0]; outIm[off] = 0;
    outRe[off + h] = re[0] - im[0]; outIm[off + h] = 0;
    for (let k = 1; k < h; k++) {
      const zr = re[k], zi = im[k];
      const cr = re[h - k], ci = -im[h - k]; // conj(Z[h−k])
      const er = 0.5 * (zr + cr), ei = 0.5 * (zi + ci); // спектр чётных отсчётов
      const or = 0.5 * (zi - ci), oi = -0.5 * (zr - cr); // спектр нечётных отсчётов
      outRe[off + k] = er + wr[k] * or - wi[k] * oi;
      outIm[off + k] = ei + wr[k] * oi + wi[k] * or;
    }
  }

  /** inRe/inIm (бины 0..n/2, с позиции off) → x (длина n, с позиции xOff). */
  function inverse(inRe, inIm, x, off = 0, xOff = 0) {
    for (let k = 0; k < h; k++) {
      const ar = inRe[off + k], ai = inIm[off + k];
      const br = inRe[off + h - k], bi = -inIm[off + h - k];
      const fer = 0.5 * (ar + br), fei = 0.5 * (ai + bi);
      const dr = 0.5 * (ar - br), di = 0.5 * (ai - bi);
      const forr = dr * wr[k] + di * wi[k]; // D·conj(W^k)
      const foi = di * wr[k] - dr * wi[k];
      const r = rev[k];
      re[r] = fer - foi; im[r] = fei + forr;
    }
    butterflies(1);
    const s = 1 / h;
    for (let j = 0; j < h; j++) { x[xOff + 2 * j] = re[j] * s; x[xOff + 2 * j + 1] = im[j] * s; }
  }

  return { n, bins: h + 1, forward, inverse };
}

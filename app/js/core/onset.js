// Детектор атак: резкий скачок rms над экспоненциальным средним.
export function createOnsetDetector(opts = {}) {
  const { ratio = 1.8, minRms = 0.01, refractoryMs = 120 } = opts;
  const ALPHA = 0.05;
  let base = null;
  let lastT = -Infinity;
  return function onset(r, tMs) {
    if (base === null) base = r;
    const hit = r > minRms && r > base * ratio && tMs - lastT >= refractoryMs;
    base += ALPHA * (r - base);
    if (hit) { lastT = tMs; return true; }
    return false;
  };
}

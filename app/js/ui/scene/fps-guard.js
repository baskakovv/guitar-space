// Сторож плавности: если кадры долго не успевают, сцена отключает свечение. Решение не отменяется — картинка не мигает.
const PAUSE_MS = 500; // вкладку свернули или песня стояла — это не медленный планшет

/** createFpsGuard({slowMs, spanMs}) → {feed(dtMs) → true, когда пора упростить} */
export function createFpsGuard({ slowMs = 22, spanMs = 2000 } = {}) {
  let sum = 0, n = 0, lite = false;
  return {
    feed(dt) {
      if (lite || !(dt > 0) || dt > PAUSE_MS) return lite;
      sum += dt; n++;
      if (sum >= spanMs) { lite = sum / n > slowMs; sum = 0; n = 0; }
      return lite;
    },
  };
}

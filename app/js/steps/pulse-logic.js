// Шаг pulse: «калитка» круга. Пауза (объяснение) обрывает идущий круг, после неё круг начинается заново с отсчёта,
// а сама пауза не считается неудачной попыткой.
export function createRoundGate() {
  let token = 0, paused = false, pauses = 0, wake = null, waiting = null;
  return {
    /** Начать круг: возвращает его номер. */
    begin() { return ++token; },
    /** Круг ещё идёт (его не оборвала пауза). */
    alive(t) { return t === token && !paused; },
    pause() { if (paused) return; paused = true; pauses++; token++; waiting = new Promise((r) => { wake = r; }); },
    resume() { if (!paused) return; paused = false; wake?.(); wake = null; waiting = null; },
    /** Промис, который выполняется, когда паузы нет. */
    whenResumed() { return waiting ?? Promise.resolve(); },
    pauses: () => pauses,
  };
}

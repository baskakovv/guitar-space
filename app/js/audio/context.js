// Один AudioContext на приложение; создаётся лениво.
// Весь звук приложения (синтезатор, голос Аккордия) идёт через мастер-шину getMaster(): она подключена к динамику и
// служит опорой для подавления эха в mic.js. Мимо шины (сразу в destination) не играет ничего — иначе микрофон
// примет такой звук за игру ребёнка. Исключение — speechSynthesis (браузер не даёт его в Web Audio).
let ctx = null;
const masters = new WeakMap();

export function getAudioContext() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    ctx = new AC();
  }
  return ctx;
}

/** Мастер-шина контекста c: GainNode → destination (одна на контекст). */
export function getMaster(c = getAudioContext()) {
  let m = masters.get(c);
  if (!m) {
    m = c.createGain();
    m.gain.value = 1;
    m.connect(c.destination);
    masters.set(c, m);
  }
  return m;
}

export async function unlockAudio() {
  try {
    const c = getAudioContext();
    if (c.state !== 'running') await c.resume();
    // тихий «пустой» звук будит iOS/Safari
    const b = c.createBuffer(1, 1, 22050);
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(getMaster(c));
    s.start(0);
  } catch (e) {
    console.warn('unlockAudio failed', e);
  }
}

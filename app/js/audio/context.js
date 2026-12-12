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

// Мягкий ограничитель: до 0,7 — как есть (линейно, подавитель эха не страдает), выше плавно уходит к 1,0.
// Голос (gain 1) вместе с синтезатором может превысить 0 dBFS; без ограничителя ЦАП срезал бы пик, а опора этого не видела
// бы (нелинейное эхо, которое не погасить). Опору подавитель берёт уже ПОСЛЕ ограничителя: connect() мастера отдаёт его выход.
const KNEE = 0.7;
export function softClip(x) {
  const a = Math.abs(x);
  if (a <= KNEE) return x;
  const y = KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE));
  return x < 0 ? -y : y;
}
function clipCurve() {
  const n = 2049; // нечётное: ноль точно в середине
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = softClip((i / (n - 1)) * 2 - 1);
  return c;
}

/**
 * Мастер-шина контекста c (одна на контекст): GainNode → мягкий ограничитель → destination.
 * Источники подключаются К мастеру (вход); а всё, что подключают ОТ мастера (опора подавителя эха), получает выход
 * ограничителя — ровно то, что уходит в динамик.
 */
export function getMaster(c = getAudioContext()) {
  let m = masters.get(c);
  if (!m) {
    m = c.createGain();
    m.gain.value = 1;
    if (c.createWaveShaper) {
      const clip = c.createWaveShaper();
      clip.curve = clipCurve();
      clip.oversample = 'none';
      m.connect(clip);
      clip.connect(c.destination);
      const into = m.connect.bind(m);
      m.connect = (dest, ...rest) => (dest === clip ? into(dest, ...rest) : clip.connect(dest, ...rest));
    } else m.connect(c.destination);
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

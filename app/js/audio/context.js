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
// бы (нелинейное эхо, которое не погасить). Опору подавитель берёт уже ПОСЛЕ ограничителя (master.ref).
// WaveShaper знает вход только в [−1, 1] по умолчанию и дальше зажимает; поэтому кривая нарисована на входе [−CLIP_IN, CLIP_IN]
// и вход перед ней делится на CLIP_IN: потолок на выходе — softClip(CLIP_IN) ≈ 1,0 (у обычной кривой на [−1, 1] он был бы 0,928).
const KNEE = 0.7;
export const CLIP_IN = 4;
export function softClip(x) {
  const a = Math.abs(x);
  if (a <= KNEE) return x;
  const y = KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE));
  return x < 0 ? -y : y;
}
/** Кривая для WaveShaper: вход узла x/CLIP_IN ∈ [−1, 1] ↔ softClip(x). */
export function clipCurve() {
  const n = 8193; // нечётное: ноль точно в середине; шаг по входу ≈ 0,001
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = softClip(((i / (n - 1)) * 2 - 1) * CLIP_IN);
  return c;
}

/**
 * Мастер-шина контекста c (одна на контекст): GainNode (вход, к нему подключаются источники) → [÷CLIP_IN] → мягкий
 * ограничитель → destination. master.ref — выход ограничителя (то, что уходит в динамик): опора подавителя эха.
 */
export function getMaster(c = getAudioContext()) {
  let m = masters.get(c);
  if (!m) {
    m = c.createGain();
    m.gain.value = 1;
    if (c.createWaveShaper) {
      const pre = c.createGain();
      pre.gain.value = 1 / CLIP_IN;
      const clip = c.createWaveShaper();
      clip.curve = clipCurve();
      clip.oversample = 'none';
      const post = c.createGain(); // выход после кривой: общий узел для динамика и опоры
      post.gain.value = 1;
      m.connect(pre); pre.connect(clip); clip.connect(post); post.connect(c.destination);
      m.ref = post;
    } else {
      m.connect(c.destination);
      m.ref = m;
    }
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

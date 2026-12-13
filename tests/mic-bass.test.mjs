// Басовые струны через микрофон планшета: основной тон 82–110 Гц маленький микрофон почти не берёт (срез ниже ~250 Гц),
// а обертоны толстой струны «растянуты» (неидеальная струна: k-я гармоника чуть выше k·f0). Период тогда не повторяется
// точно, YIN по сырому кадру даёт чёткость 0,71–0,84 < 0,85 — высоты нет, онсет без ноты (жалоба: «шестая плохо
// определяется»; B = 3·10⁻⁴: 6-я — 0/8 с высотой, 5-я и выше — 8/8). Повтор по кадру без верхов (ФНЧ 500 Гц) находит период уверенно; принимается только бас (≤ 135 Гц).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runMicPipeline, rng, gauss } from './fixtures/aec-signals.mjs';
import { lowpass, detectPitch } from '../app/js/core/pitch.js';

const SR = 48000;
const OPEN = { 6: 82.41, 5: 110.0, 4: 146.83, 1: 329.63 };

/** Щипок открытой струны: гармоники с местом щипка и спадом, неидеальность B, затем «микрофон планшета» (ФВЧ 4-го порядка). */
function strum(f0, { B = 3e-4, hp = 250, n = 8, gap = 2, seed = 1 } = {}) {
  const r = rng(seed);
  let x = new Float32Array(Math.floor(SR * (0.6 + n * gap)));
  const at = [];
  for (let j = 0; j < n; j++) {
    const i0 = Math.floor(SR * (0.5 + j * gap)), amp = 0.15 + 0.15 * r(), pos = 0.18 + 0.06 * r();
    at.push(i0 / SR);
    for (let k = 1; k <= 40; k++) {
      const fk = k * f0 * Math.sqrt(1 + B * k * k);
      if (fk > 5000) break;
      const a = (amp * Math.abs(Math.sin(Math.PI * k * pos))) / k, tau = 1.8 / (1 + 0.25 * k), ph = r() * 2 * Math.PI;
      const len = Math.min(Math.floor(SR * 1.8), x.length - i0);
      for (let i = 0; i < len; i++) { const t = i / SR; x[i0 + i] += a * Math.exp(-t / tau) * Math.min(1, i / 48) * Math.sin(ph + 2 * Math.PI * fk * t); }
    }
  }
  for (let c = 0; c < 2; c++) x = biquadHP(x, hp);
  for (let i = 0; i < x.length; i++) x[i] += 0.0005 * gauss(r);
  return { x, at };
}
function biquadHP(x, fc) {
  const w = (2 * Math.PI * fc) / SR, al = Math.sin(w) / (2 * Math.SQRT1_2), cs = Math.cos(w);
  const b0 = (1 + cs) / 2, b1 = -(1 + cs), a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
  const o = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; o[i] = v; }
  return o;
}

async function heard(f0, withAec, opts, tolCents = 30) {
  const { x, at } = strum(f0, opts);
  const p = await runMicPipeline({ sr: SR, raw: x, res: x, echo: new Float32Array(x.length), withAec,
    states: [{ sample: 0, data: { type: 'state', state: { converged: true, delayMs: 120, erleDb: 25 } } }] });
  let ok = 0, wrong = 0;
  for (const t of at) {
    const o = p.onset.find((e) => e.tMs / 1000 >= t - 0.05 && e.tMs / 1000 < t + 0.4);
    if (!o?.freq) continue;
    if (Math.abs(1200 * Math.log2(o.freq / f0)) <= tolCents) ok++; else wrong++;
  }
  return { ok, wrong, n: at.length, notes: p.note.filter((e) => Math.abs(1200 * Math.log2(440 * 2 ** ((e.midi - 69) / 12) / f0)) <= 50).length };
}

for (const withAec of [true, false]) {
  const mode = withAec ? 'с эхоподавлением' : 'в наушниках (сырой путь)';
  test(`бас через микрофон планшета, ${mode}: 6-я и 5-я струны слышны с высотой`, async () => {
    for (const s of [6, 5]) {
      const r = await heard(OPEN[s], withAec, { seed: s });
      assert.ok(r.ok >= r.n - 1, `${s}-я струна: с верной высотой ${r.ok}/${r.n}, неверной ${r.wrong}`);
      assert.equal(r.wrong, 0, `${s}-я струна: неверная высота`);
      assert.ok(r.notes > 0, `${s}-я струна: нет событий note (по ним слушает проверка струн)`);
    }
  });
  test(`бас через микрофон планшета, ${mode}: 4-я и 1-я струны без изменений`, async () => {
    for (const s of [4, 1]) {
      const r = await heard(OPEN[s], withAec, { seed: s });
      assert.ok(r.ok >= r.n - 1, `${s}-я струна: с верной высотой ${r.ok}/${r.n}`);
      assert.equal(r.wrong, 0, `${s}-я струна: неверная высота`);
    }
  });
  // сильно растянутые обертоны (короткая мензура, жёсткая струна): найденный период чуть выше — до +30 центов, в допуске судьи
  test(`бас, сильная неидеальность струны, ${mode}: 6-я и 5-я всё равно слышны`, async () => {
    for (const s of [6, 5]) {
      const r = await heard(OPEN[s], withAec, { seed: 10 + s, B: 6e-4 }, 40);
      assert.ok(r.ok >= r.n - 1, `${s}-я струна: с верной высотой ${r.ok}/${r.n}, неверной ${r.wrong}`);
    }
  });
}

test('lowpass: 82 Гц проходит, 2 кГц глушится', () => {
  const sine = (f) => Float32Array.from({ length: 4096 }, (_, i) => Math.sin((2 * Math.PI * f * i) / SR));
  const rmsTail = (y) => Math.sqrt(y.subarray(1024).reduce((s, v) => s + v * v, 0) / (y.length - 1024));
  assert.ok(rmsTail(lowpass(sine(82), SR, 500)) > 0.69, 'бас ослаблен');
  assert.ok(rmsTail(lowpass(sine(2000), SR, 500)) < 0.03, 'верх не заглушен (нужно ≥ 27 дБ)');
  const p = detectPitch(lowpass(sine(82.41), SR, 500).subarray(1024), SR);
  assert.ok(p && Math.abs(1200 * Math.log2(p.freq / 82.41)) < 5);
});

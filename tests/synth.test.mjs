import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPluck } from '../app/js/audio/synth.js';
import { detectPitch } from '../app/js/core/pitch.js';
import { midiToFreq } from '../app/js/core/notes.js';

const SR = 44100;
for (const [name, midi] of [['E2', 40], ['G3', 55], ['B3', 59], ['E4', 64], ['A2', 45], ['D3', 50]]) {
  test(`renderPluck ${name} в строю (±5 центов)`, () => {
    const f = midiToFreq(midi);
    const buf = renderPluck(f, SR, 1.8);
    const win = buf.slice(Math.floor(SR * 0.15), Math.floor(SR * 0.15) + 8192);
    const r = detectPitch(win, SR);
    assert.ok(r, 'pitch found');
    const cents = 1200 * Math.log2(r.freq / f);
    assert.ok(Math.abs(cents) <= 5, `${name}: ${cents.toFixed(2)} cents`);
  });
}

test('renderPluck нормирован и не NaN', () => {
  const b = renderPluck(110, SR, 0.5);
  let peak = 0;
  for (const x of b) { assert.ok(Number.isFinite(x)); peak = Math.max(peak, Math.abs(x)); }
  assert.ok(Math.abs(peak - 1) < 1e-6);
});

// ---- synth.cancel: запланированные звуки обрываются, звучащие гаснут за 30 мс
import { createSynth } from '../app/js/audio/synth.js';
function fakeCtx() {
  const srcs = [], gains = [];
  const param = () => ({ value: 1, cancels: 0, ramps: [], setValueAtTime() {}, linearRampToValueAtTime(v, t) { this.ramps.push([v, t]); }, exponentialRampToValueAtTime() {}, cancelScheduledValues() { this.cancels++; } });
  const node = (extra = {}) => ({ connect(n) { return n; }, disconnect() {}, ...extra });
  const ctx = {
    currentTime: 10, sampleRate: 8000, destination: node(),
    createGain: () => { const g = node({ gain: param() }); gains.push(g); return g; },
    createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBuffer: (c, n) => ({ duration: n / 8000, getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => { const s = node({ buffer: null, stops: [], started: null, start(w) { this.started = w; }, stop(w) { this.stops.push(w); }, addEventListener(t, f) { if (t === 'ended') this.end = f; } }); srcs.push(s); return s; },
    createOscillator: () => { const s = node({ frequency: param(), stops: [], started: null, start(w) { this.started = w; }, stop(w) { this.stops.push(w); }, addEventListener(t, f) { if (t === 'ended') this.end = f; } }); srcs.push(s); return s; },
    createBiquadFilter: () => node({ frequency: param(), Q: param() }),
  };
  return { ctx, srcs, gains };
}

test('synth.cancel(): жёсткая — будущие щипки останавливаются, звучащий гаснет за 30 мс, закончившиеся не трогаем', () => {
  const { ctx, srcs } = fakeCtx();
  const synth = createSynth(ctx, { output: { connect() {} } });
  synth.pluck(52, 10.5);           // впереди
  synth.pluck(55, 9.9);            // уже звучит
  synth.pluck(57, 9.0);            // уже закончился
  srcs[2].end();
  const before = srcs.map((s) => s.stops.length);
  synth.cancel();
  assert.equal(srcs[0].stops.length, before[0] + 1, 'будущий: stop() вызван');
  assert.equal(srcs[0].stops.at(-1), undefined, 'сразу, без отсрочки');
  assert.equal(srcs[1].stops.length, before[1] + 1);
  assert.ok(Math.abs(srcs[1].stops.at(-1) - 10.04) < 1e-9, 'звучащий: stop через ~40 мс');
  assert.equal(srcs[2].stops.length, before[2], 'закончившийся не трогаем');
  synth.cancel(); // повтор безопасен
});

test('synth.cancel(after): обрывается только то, что стартует не раньше after; начавшееся (хвост колокольчика) не трогаем', () => {
  const { ctx, srcs } = fakeCtx();
  const synth = createSynth(ctx, { output: { connect() {} } });
  synth.bell(60, 10.2);   // 2 осциллятора, старт раньше after
  synth.click(10.3);      // старт позже after
  const before = srcs.map((s) => s.stops.length);
  synth.cancel(10.25);
  const bell = srcs.slice(0, 2), click = srcs[2];
  bell.forEach((s, i) => assert.equal(s.stops.length, before[i], 'колокольчик не тронут'));
  assert.equal(click.stops.length, before[2] + 1);
  assert.equal(click.stops.at(-1), undefined, 'click оборван сразу');
});

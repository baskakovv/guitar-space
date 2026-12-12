import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaylog, leadMidi } from '../app/js/audio/playlog.js';

const freqs = (a) => a.map((n) => n.freq).sort((x, y) => x - y);

test('playlog: activeAt respects delay and duration', () => {
  const pl = createPlaylog();
  pl.note(440, 1.0, 0.5); // звучит 1,0…1,5 с по часам контекста
  pl.note(330, 2.0, 0.2);
  assert.deepEqual(freqs(pl.activeAt(1.2)), [440]);
  assert.deepEqual(freqs(pl.activeAt(1.2, 0.3)), []); // в микрофоне через 0,3 с: на 1,2 с ещё не дошла
  assert.deepEqual(freqs(pl.activeAt(1.4, 0.3)), [440]);
  assert.deepEqual(freqs(pl.activeAt(1.8, 0.3)), [440]); // 1,5 — последний миг
  assert.deepEqual(freqs(pl.activeAt(1.81, 0.3)), []);
  assert.deepEqual(freqs(pl.activeAt(2.1)), [330]);
  assert.deepEqual(freqs(pl.activeAt(2.25)), []);
  assert.deepEqual(freqs(pl.activeAt(2.25, 0, 0.1)), [330]); // запас по краям
  assert.deepEqual(freqs(pl.activeAt(0.95, 0, 0.1)), [440]);
});

test('playlog: matches сравнивает высоту ±40 центов, без нот и пауз — нет совпадения', () => {
  const pl = createPlaylog();
  pl.note(659.26, 4.0, 0.8);
  assert.equal(pl.matches(659.26 * Math.pow(2, 35 / 1200), 4.3, 0.1), true);
  assert.equal(pl.matches(659.26 * Math.pow(2, 45 / 1200), 4.3, 0.1), false);
  assert.equal(pl.matches(329.63, 4.3, 0.1), false); // октава ниже — это нота ребёнка, не эхо
  assert.equal(pl.matches(659.26, 5.5, 0.1), false);
  assert.equal(pl.matches(null, 4.3, 0.1), false);
  pl.note(0, 1, 1); pl.note(NaN, 1, 1); // мусор не записывается
  assert.equal(pl.activeAt(1.5).length, 0);
});

test('playlog: старые ноты забываются', () => {
  const pl = createPlaylog({ keepSec: 5 });
  for (let i = 0; i < 1000; i++) pl.note(440, i * 0.1, 0.1);
  assert.ok(pl.size <= 60, `size ${pl.size}`);
  assert.deepEqual(freqs(pl.activeAt(99.95)), [440]);
});

test('вместе: мелодия в регистре ребёнка звучит на октаву выше, вне регистра — как есть', () => {
  const kid = [55, 64]; // G3…E4
  assert.equal(leadMidi(64, kid), 76);
  assert.equal(leadMidi(55, kid), 67);
  assert.equal(leadMidi(54, kid), 66); // ±1 полутон тоже регистр ребёнка
  assert.equal(leadMidi(65, kid), 77);
  assert.equal(leadMidi(67, kid), 67);
  assert.equal(leadMidi(50, kid), 50);
  assert.equal(leadMidi(60, [40, 64]), 72); // строго выше верхней границы +1
  assert.equal(leadMidi(52, [40, 64]), 76);
});

// ---- синтезатор пишет свои ноты в журнал и играет в мастер-шину ----
import { createSynth } from '../app/js/audio/synth.js';

function fakeCtx() {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = (extra = {}) => ({ connect(d) { (this.to ??= []).push(d); return d; }, disconnect() {}, start() {}, stop() {}, ...extra });
  return {
    sampleRate: 44100, currentTime: 0,
    createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createGain: () => node({ gain: param() }),
    createBufferSource: () => node({ buffer: null }),
    createOscillator: () => node({ type: '', frequency: param() }),
    createBiquadFilter: () => node({ type: '', frequency: param(), Q: param() }),
    createBuffer: (ch, n, sr) => { const d = new Float32Array(n); return { duration: n / sr, getChannelData: () => d }; },
  };
}

test('synth: всё в output (мастер-шину), ноты — в playlog; lead поднимает ноту из регистра ребёнка', () => {
  const ctx = fakeCtx();
  const master = { name: 'master', connect() {} };
  const pl = createPlaylog();
  const synth = createSynth(ctx, { output: master, playlog: pl });
  synth.pluck(64, 1.0, { dur: 1 });
  synth.bell(76, 2.0, { dur: 0.5 });
  synth.click(3.0);
  assert.ok(pl.matches(329.63, 1.5), 'щипок E4 в журнале');
  assert.ok(pl.matches(659.26, 2.2), 'колокольчик E5 в журнале');
  assert.ok(pl.matches(1000, 3.02), 'щелчок метронома в журнале');
  assert.equal(pl.matches(329.63, 2.2), false, 'щипок уже отзвучал');
  assert.equal(synth.lead(64, 4.0, { kidRange: [40, 64] }), 76, 'E4 в регистре ребёнка → E5');
  assert.ok(pl.matches(659.26, 4.1));
  assert.equal(synth.lead(81, 5.0, { kidRange: [40, 64] }), 81, 'A5 и так выше');
  assert.ok(synth.whoosh(6.0) > 0.5, '«вжух» длится около секунды');
});

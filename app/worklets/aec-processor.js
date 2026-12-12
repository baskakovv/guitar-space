// AudioWorklet «aec»: вход 0 — микрофон, вход 1 — опора (мастер-шина приложения).
// Выход 0 — остаток (микрофон без эха), выход 1 — оценка остаточного эха для гейта в mic.js.
// Блок (AEC_BLOCK = 256 отсчётов) собирается из квантов по 128; его обработка разбита на 4 стадии и размазана
// по квантам блока, поэтому каждый process() дешёвый. Задержка выхода ровно 2 блока. Память после создания не выделяется.
import { createAec, AEC_STAGES, AEC_BLOCK } from '../js/core/aec.js';

const BLOCK = AEC_BLOCK;
const STATE_EVERY_SEC = 0.1;

class AecProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options?.processorOptions ?? {};
    this.aec = createAec({ sampleRate, blockSize: BLOCK, maxDelayMs: o.maxDelayMs ?? 400, tune: o.tune });
    this.colMic = new Float32Array(BLOCK);
    this.colRef = new Float32Array(BLOCK);
    this.outRes = new Float32Array(BLOCK);
    this.outEcho = new Float32Array(BLOCK);
    this.pos = 0;
    this.stage = AEC_STAGES;
    this.inflight = false;
    this.enabled = true;
    this.sinceState = 0;
    this.stateEvery = Math.round(STATE_EVERY_SEC * sampleRate);
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'enable') {
        const on = Boolean(m.on);
        if (on && !this.enabled) { this.pos = 0; this.inflight = false; this.stage = AEC_STAGES; this.outRes.fill(0); this.outEcho.fill(0); }
        this.enabled = on;
      } else if (m.type === 'reset') {
        this.aec.reset();
      }
    };
  }

  process(inputs, outputs) {
    const mic = inputs[0] && inputs[0][0];
    const ref = inputs[1] && inputs[1][0];
    const o0 = outputs[0] && outputs[0][0];
    const o1 = outputs[1] && outputs[1][0];
    const n = o0 ? o0.length : mic ? mic.length : 128;
    if (!this.enabled) { // «наушники»: сырой микрофон, оценки эха нет
      if (o0) { if (mic) o0.set(mic); else o0.fill(0); }
      if (o1) o1.fill(0);
      return true;
    }
    let i = 0;
    while (i < n) {
      const take = Math.min(n - i, BLOCK - this.pos);
      for (let j = 0; j < take; j++) {
        const p = this.pos + j, q = i + j;
        this.colMic[p] = mic ? mic[q] : 0;
        this.colRef[p] = ref ? ref[q] : 0;
        if (o0) o0[q] = this.outRes[p];
        if (o1) o1[q] = this.outEcho[p];
      }
      if (this.inflight) { // стадии поровну на кванты блока
        const upto = Math.min(AEC_STAGES, Math.ceil((AEC_STAGES * (this.pos + take)) / BLOCK));
        while (this.stage < upto) this.aec.step(this.stage++);
      }
      this.pos += take;
      i += take;
      if (this.pos === BLOCK) {
        if (this.inflight) {
          while (this.stage < AEC_STAGES) this.aec.step(this.stage++);
          this.aec.read(this.outRes, this.outEcho);
        }
        this.aec.load(this.colMic, this.colRef);
        this.inflight = true;
        this.stage = 0;
        this.pos = 0;
      }
    }
    this.sinceState += n;
    if (this.sinceState >= this.stateEvery) {
      this.sinceState = 0;
      const s = this.aec.state;
      this.port.postMessage({
        type: 'state',
        state: { delayMs: s.delayMs, erleDb: s.erleDb, doubleTalk: s.doubleTalk, converged: s.converged, offsetMs: s.offsetMs },
      });
    }
    return true;
  }
}

registerProcessor('aec', AecProcessor);

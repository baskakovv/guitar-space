// AudioWorklet «aec»: вход 0 — микрофон, вход 1 — опора (мастер-шина приложения).
// Выход 0 — остаток (микрофон без эха), выход 1 — оценка остаточного эха для гейта в mic.js.
// Блок (processorOptions.blockSize, по умолчанию AEC_BLOCK = 256 отсчётов) собирается из квантов по 128; его обработка
// разбита на 4 стадии и размазана по квантам блока, поэтому каждый process() дешёвый. Задержка выхода ровно 2 блока,
// с постфильтром по бинам (processorOptions.post, по умолчанию да) — 3: выход 0 — маскированный остаток, выход 1 —
// оценка эха, прошедшего маску.
// Память после создания не выделяется (кроме сообщений: состояние раз в 0,1 с, снимок фильтра — по запросу).
// Сообщения: {type:'enable', on} — «наушники» (сырой микрофон); {type:'learn', on} — шаг слушает ребёнка (фильтр замирает);
// {type:'import', state} — восстановить фильтр; {type:'export'} → {type:'snapshot', state|null}; {type:'reset'};
// {type:'reconfigure', maxDelayMs} — задержка вывода оказалась больше: фильтр пересоздаётся с бо́льшим запасом.
import { createAec, AEC_STAGES, AEC_BLOCK } from '../js/core/aec.js';

const STATE_EVERY_SEC = 0.1;

class AecProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options?.processorOptions ?? {};
    const B = Number.isInteger(o.blockSize) && o.blockSize >= 128 && (o.blockSize & (o.blockSize - 1)) === 0 ? o.blockSize : AEC_BLOCK;
    this.B = B;
    this.opts = {
      sampleRate, blockSize: B, maxDelayMs: o.maxDelayMs ?? 400, tailMs: o.tailMs ?? 150,
      delayMs: Number.isFinite(o.delayMs) ? o.delayMs : null, post: o.post !== false, tune: o.tune,
    };
    this.aec = createAec(this.opts);
    this.colMic = new Float32Array(B);
    this.colRef = new Float32Array(B);
    this.outRes = new Float32Array(B);
    this.outEcho = new Float32Array(B);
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
      } else if (m.type === 'learn') {
        this.aec.setLearning(m.on);
      } else if (m.type === 'import') {
        const ok = this.aec.importState(m.state);
        this.port.postMessage({ type: 'imported', ok });
      } else if (m.type === 'export') {
        const st = this.aec.exportState();
        this.port.postMessage({ type: 'snapshot', state: st }, st ? [st.W.buffer] : []);
      } else if (m.type === 'reset') {
        this.aec.reset();
      } else if (m.type === 'reconfigure' && Number.isFinite(m.maxDelayMs) && m.maxDelayMs > this.opts.maxDelayMs) {
        // задержка вывода выросла: фильтр с бо́льшим запасом (одно выделение памяти; сошедшийся фильтр переносим)
        const keep = this.aec.exportState({ internal: true });
        const learning = this.aec.state.learning;
        this.opts = { ...this.opts, maxDelayMs: m.maxDelayMs, delayMs: this.aec.state.delayMs };
        this.aec = createAec(this.opts);
        if (keep) this.aec.importState(keep);
        this.aec.setLearning(learning);
        this.pos = 0; this.inflight = false; this.stage = AEC_STAGES; this.outRes.fill(0); this.outEcho.fill(0);
      }
    };
  }

  process(inputs, outputs) {
    const B = this.B;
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
      const take = Math.min(n - i, B - this.pos);
      for (let j = 0; j < take; j++) {
        const p = this.pos + j, q = i + j;
        this.colMic[p] = mic ? mic[q] : 0;
        this.colRef[p] = ref ? ref[q] : 0;
        if (o0) o0[q] = this.outRes[p];
        if (o1) o1[q] = this.outEcho[p];
      }
      if (this.inflight) { // стадии поровну на кванты блока
        const upto = Math.min(AEC_STAGES, Math.ceil((AEC_STAGES * (this.pos + take)) / B));
        while (this.stage < upto) this.aec.step(this.stage++);
      }
      this.pos += take;
      i += take;
      if (this.pos === B) {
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
        state: {
          delayMs: s.delayMs, erleDb: s.erleDb, doubleTalk: s.doubleTalk, converged: s.converged, offsetMs: s.offsetMs,
          learning: s.learning, restored: s.restored,
        },
      });
    }
    return true;
  }
}

registerProcessor('aec', AecProcessor);

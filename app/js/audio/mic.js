// Микрофон: события note / onset / level. Анализ — AnalyserNode + setInterval(30 мс).
// С deps.reference (мастер-шина приложения) микрофон идёт через ворклет «aec»: вход 0 — микрофон, вход 1 — всё, что
// играет приложение. Анализируется выход 0 — микрофон без эха; выход 1 — оценка остаточного эха для гейта:
// атака/нота принимается, только если остаток громче оценки эха на 9 дБ, а нота, совпавшая по высоте (±40 центов)
// с нотой приложения из playlog, — на 12 дБ. В режиме «наушники» (или без AudioWorklet) — прежний сырой путь.
import { detectPitch, rms as calcRms } from '../core/pitch.js';
import { createOnsetDetector } from '../core/onset.js';
import { AEC_BLOCK } from '../core/aec.js';
import { createBus, noteFromFreq } from './mic-bus.js';

const INTERVAL_MS = 30;
const NOTE_CLARITY = 0.85;
const NOTE_RMS = 0.008;
const STABLE_CENTS = 30;
const ONSET_TIMEOUT_MS = 150;

const GATE_DB = 9; // остаток выше оценки остаточного эха — это ребёнок
const PITCH_GATE_DB = 12; // а если высота совпала с нотой приложения — нужен запас больше
const EMIT_GATE_DB = 3; // атака без высоты к моменту выдачи всё ещё заметно громче эха
const EMIT_PITCH_GATE_DB = 0; // атака с высотой (не нотой приложения) — остаток хотя бы не тише оценки эха
const GATE_WINDOW = 2048; // окно сравнения (≈ 43 мс): свежая часть кадра
const LATENCY_SAMPLES = 2 * AEC_BLOCK; // ворклет отдаёт остаток на два блока позже
const PLAYLOG_SLACK_SEC = 0.12; // хвост комнаты и неточность часов
const UNKNOWN_DELAY_SEC = 0.2, UNKNOWN_SLACK_SEC = 0.25; // задержка ещё не измерена

function energyTail(buf, n) {
  let s = 0;
  for (let i = buf.length - n; i < buf.length; i++) s += buf[i] * buf[i];
  return s;
}

export function createMic(ctx, deps = {}) {
  const now = deps.now ?? (() => performance.now());
  const setIv = deps.setInterval ?? ((f, ms) => setInterval(f, ms));
  const headphones = deps.headphones ?? (() => false);
  const bus = createBus();
  let startPromise = null;
  let timer = null;
  let pending = null; // { t0, rms, last: freq|null, margin }

  const mic = {
    state: 'off',
    muted: false,
    stream: null,
    on: bus.on,
    /** Состояние эхоподавления: active — микрофон слушается через AEC; остальное присылает ворклет. */
    aec: { active: false, delayMs: null, erleDb: null, doubleTalk: false, converged: false },
    mute() { mic.muted = true; pending = null; },
    unmute() { mic.muted = false; },
    start() {
      startPromise ??= doStart();
      return startPromise;
    },
  };

  async function doStart() {
    let stream = null;
    try {
      const md = globalThis.navigator?.mediaDevices;
      if (!md?.getUserMedia) return (mic.state = 'unavailable');
      stream = await md.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      try { if (ctx.state !== 'running') await ctx.resume(); } catch { /* ignore */ }
      const src = ctx.createMediaStreamSource(stream);
      const raw = ctx.createAnalyser();
      raw.fftSize = 4096;
      src.connect(raw);
      mic.stream = stream;
      const aec = await connectAec(src);
      if (aec && headphones()) { aec.on = false; aec.node.port.postMessage({ type: 'enable', on: false }); }
      mic.aec.active = Boolean(aec && aec.on);
      const ana = { raw, buf: new Float32Array(raw.fftSize), aec };
      const detect = createOnsetDetector();
      timer = setIv(() => tick(ana, detect), INTERVAL_MS);
      return (mic.state = 'ok');
    } catch (e) {
      try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      mic.stream = null;
      const name = e?.name;
      return (mic.state = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  }

  /** Ворклет AEC и его анализаторы; null — работаем по-старому (нет опоры, нет AudioWorklet или ошибка загрузки). */
  async function connectAec(src) {
    const Node = deps.AudioWorkletNode ?? globalThis.AudioWorkletNode;
    if (!deps.reference || !Node || !ctx.audioWorklet) return null;
    try {
      await ctx.audioWorklet.addModule(deps.workletUrl ?? new URL('../../worklets/aec-processor.js', import.meta.url).href);
      const lat = (Number(ctx.outputLatency) || 0) + (Number(ctx.baseLatency) || 0);
      const maxDelayMs = Math.min(800, Math.max(400, Math.round(lat * 1000 + 250)));
      const node = new Node(ctx, 'aec', {
        numberOfInputs: 2, numberOfOutputs: 2, outputChannelCount: [1, 1], channelCount: 1, channelCountMode: 'explicit',
        processorOptions: { maxDelayMs },
      });
      src.connect(node, 0, 0);
      deps.reference.connect(node, 0, 1);
      const res = ctx.createAnalyser();
      res.fftSize = 4096;
      const echo = ctx.createAnalyser();
      echo.fftSize = GATE_WINDOW;
      node.connect(res, 0, 0);
      node.connect(echo, 1, 0);
      node.port.onmessage = (e) => {
        const m = e?.data;
        if (m?.type !== 'state' || !m.state) return;
        const s = m.state;
        mic.aec.delayMs = Number.isFinite(s.delayMs) ? s.delayMs : null;
        mic.aec.erleDb = Number.isFinite(s.erleDb) ? s.erleDb : null;
        mic.aec.doubleTalk = Boolean(s.doubleTalk);
        mic.aec.converged = Boolean(s.converged);
      };
      return { node, res, echo, resBuf: new Float32Array(res.fftSize), echoBuf: new Float32Array(echo.fftSize), on: true };
    } catch (e) {
      console.warn('AEC недоступен, микрофон без эхоподавления', e);
      return null;
    }
  }

  /** Режим наушников включён/выключен (проверяем на каждом тике — отец может переключить в любой момент). */
  function syncMode(ana, detect) {
    const a = ana.aec;
    if (!a) { mic.aec.active = false; return false; }
    const want = !headphones();
    if (want !== a.on) {
      a.on = want;
      try { a.node.port.postMessage({ type: 'enable', on: want }); } catch { /* ignore */ }
      pending = null;
      detect.reset?.();
    }
    mic.aec.active = want;
    return want;
  }

  function tick(ana, detect) {
    if (ctx.state !== 'running') return;
    const useAec = syncMode(ana, detect);
    let buf, margin = Infinity, tMs = now();
    if (useAec) {
      const a = ana.aec;
      a.res.getFloatTimeDomainData(a.resBuf);
      a.echo.getFloatTimeDomainData(a.echoBuf);
      buf = a.resBuf;
      const er = energyTail(buf, GATE_WINDOW), ee = energyTail(a.echoBuf, GATE_WINDOW);
      margin = ee > 0 ? 10 * Math.log10((er + 1e-20) / ee) : Infinity;
      tMs -= (LATENCY_SAMPLES / ctx.sampleRate) * 1000;
    } else {
      ana.raw.getFloatTimeDomainData(ana.buf);
      buf = ana.buf;
    }
    const r = calcRms(buf);
    bus.emit('level', { rms: r });
    // детектор обновляем всегда, чтобы база не «залипала» во время приглушения
    const attack = detect(r, tMs);
    if (mic.muted) return;

    let p = null, appNote = false;
    // высоту ищем, если гейт открыт — или если уже идёт чистая атака (ребёнок начал раньше, чем пришло эхо)
    const gateOk = margin >= GATE_DB;
    if (r > NOTE_RMS && (gateOk || pending)) {
      p = detectPitch(buf, ctx.sampleRate);
      if (p && !(p.clarity > NOTE_CLARITY)) p = null;
      if (p && margin < PITCH_GATE_DB && isAppNote(p.freq)) { p = null; appNote = true; } // нота приложения из динамика
    }
    if (p && gateOk) bus.emit('note', { ...noteFromFreq(p.freq), clarity: p.clarity, rms: r, tMs });

    if (attack) {
      // новая атака, пока прежняя не завершена: сначала выдаём прежнюю
      if (pending) emitOnset(pending, pending.last, margin);
      pending = gateOk ? { t0: tMs, rms: r, last: null, margin } : null; // атака эха — не наша
    }
    if (!pending) return;
    if (appNote) pending.appNote = true;
    if (p) {
      const prev = pending.last;
      if (prev && Math.abs(1200 * Math.log2(p.freq / prev)) <= STABLE_CENTS) {
        emitOnset(pending, p.freq, margin);
        pending = null;
        return;
      }
      pending.last = p.freq;
    } else {
      pending.last = null; // «2 кадра подряд»
    }
    if (tMs - pending.t0 >= ONSET_TIMEOUT_MS) {
      emitOnset(pending, null, margin);
      pending = null;
    }
  }

  function emitOnset(pd, freq, marginNow) {
    if (marginNow < (freq ? EMIT_PITCH_GATE_DB : EMIT_GATE_DB)) return; // к выдаче остаток утонул в эхе — это было эхо
    if (!freq && pd.appNote) return; // высота совпадала с нотой приложения — это она и была
    if (freq && pd.margin < PITCH_GATE_DB && isAppNote(freq)) return;
    bus.emit('onset', { tMs: pd.t0, freq, rms: pd.rms });
  }

  /** Звучит ли сейчас в микрофоне нота приложения той же высоты (±40 центов). */
  function isAppNote(freq) {
    const log = deps.playlog;
    if (!log || !(freq > 0) || !Number.isFinite(ctx.currentTime)) return false;
    const t = ctx.currentTime - LATENCY_SAMPLES / ctx.sampleRate;
    const d = mic.aec.delayMs;
    return d == null
      ? log.matches(freq, t, UNKNOWN_DELAY_SEC, UNKNOWN_SLACK_SEC)
      : log.matches(freq, t, d / 1000, PLAYLOG_SLACK_SEC);
  }

  return mic;
}

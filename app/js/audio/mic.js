// Микрофон: события note / onset / level. Анализ — AnalyserNode + setInterval(30 мс).
// С deps.reference (мастер-шина приложения) микрофон идёт через ворклет «aec»: вход 0 — микрофон, вход 1 — всё, что
// играет приложение. Анализируется выход 0 — микрофон без эха (после маски по бинам); выход 1 — оценка остаточного
// эха для гейта: атака принимается, только если остаток громче оценки эха на GATE_DB (12 дБ), атака без высоты —
// на UNPITCHED_DB, а нота, совпавшая по высоте (±40 центов) с нотой приложения из playlog, — на PITCH_GATE_DB (15 дБ)
// по запасу у атаки. В режиме «наушники» (или без AudioWorklet) — прежний сырой путь.
// deps.trace(row) — отладочный крючок (строки тиков и выдачи онсетов) для стендов и скриптов разбора; в приложении не задан.
//
// Когда фильтр учится: только в «окнах настройки» — mic.tuning(true) («Аккордий настраивает уши», фаза «слушаю эхо»
// проверки звука) — или пока он ещё не сошёлся. Сошедшийся фильтр вне окон заморожен: ребёнок с гитарой в руках
// играет и между шагами (пока Аккордий говорит), и обучение на гитаре портит фильтр. mic.listening(true) — шаг слушает
// игру ребёнка: фильтр не учится никогда (вешает это общий listen() шагов, steps/mic-util.js). Если слушать некому
// (нет подписчиков onset/note) дольше AUTO_RELEASE_MS, listening снимается сам.
// Запасной путь: шаг слушает, а фильтр не сошёлся дольше FALLBACK_MS (наушники при выключенном переключателе — эха
// нет и сходиться не на чем; очень тихо; фильтр сброшен сторожем) — читаем сырой микрофон без гейта, как в режиме
// «наушники», пока фильтр снова не сойдётся. Иначе осторожный гейт глушит всё, пока звучит приложение.
// Фильтр сохраняется (deps.aecStore) в конце окна настройки, если он хорошо работает; при старте — восстанавливается
// (ворклет проверит его первую секунду звука) и стартует с задержки прошлой проверки (deps.aecSeed).
import { detectPitch, lowpass, rms as calcRms } from '../core/pitch.js';
import { createOnsetDetector } from '../core/onset.js';
import { AEC_BLOCK } from '../core/aec.js';
import { createBus, noteFromFreq } from './mic-bus.js';
import { aecKey } from '../store/aec-store.js';

const INTERVAL_MS = 30;
const NOTE_CLARITY = 0.85;
const NOTE_RMS = 0.008;
const STABLE_CENTS = 30;
const ONSET_TIMEOUT_MS = 150;
const AEC_ONSET_TIMEOUT_MS = 210; // с AEC высота устанавливается дольше: остаток эха и звон прежней ноты
const AEC_PITCH_WIN = 2048; // с AEC высоту свежей атаки ищем по последним 43 мс кадра
// Бас (6-я и 5-я струны): основной тон маленький микрофон почти не берёт, а обертоны толстой струны «растянуты» — период
// по сырому кадру не повторяется точно (чёткость < NOTE_CLARITY). Тогда второй поиск по кадру без верхов (ФНЧ), и только бас.
const BASS_LP_HZ = 500;
const BASS_MIN_HZ = 75; // ниже ми 6-й струны (82 Гц) — это общий период двух звенящих нот, а не струна
const BASS_MAX_HZ = 135; // до́ 3-го лада 5-й струны (131 Гц)
const LP_SETTLE = 256; // начало отфильтрованного кадра — переходный процесс фильтра
const SUBHARM_THRESHOLD = 0.35; // YIN взял 2–5 периодов вместо одного: на kf периодичность почти такая же
const REFRACTORY_MS = 120; // между принятыми атаками (отвергнутые атаки эха её не занимают)
const RISE = 1.15; // новая атака — только на подъёме уровня: тянущаяся нота не «атакует» снова, пока база догоняет

const GATE_DB = 12; // остаток выше оценки эха (после маски по бинам) — это ребёнок
const PITCH_GATE_DB = 15; // а если высота совпала с нотой приложения — нужен запас больше (по запасу у атаки)
const UNPITCHED_DB = 15; // атака без высоты — тоже с запасом больше (эхо щелчка, просочившийся остаток)
const EMIT_GATE_DB = 3; // атака без высоты к моменту выдачи всё ещё заметно громче эха
const EMIT_PITCH_GATE_DB = 6; // атака с высотой — к выдаче остаток всё ещё на 6 дБ выше оценки эха …
const EMIT_SLACK_DB = 9; // … или запас у атаки был с избытком (эхо приложения пришло после атаки ребёнка — это нормально)
const DEDUPE_MS = 250, DEDUPE_CENTS = 50; // повторная «атака» той же высоты сразу после принятой — это та же нота
const GATE_WINDOW = 2048; // окно сравнения (≈ 43 мс): свежая часть кадра
const LATENCY_BLOCKS = 2; // ворклет отдаёт остаток на два блока позже (+1 с постфильтром по бинам)
const PLAYLOG_SLACK_SEC = 0.12; // хвост комнаты и неточность часов
const UNKNOWN_DELAY_SEC = 0.2, UNKNOWN_SLACK_SEC = 0.25; // задержка ещё не измерена
const AUTO_RELEASE_MS = 5000;
const SAVE_EVERY_MS = 60000, SAVE_MIN_DB = 15;
const LATENCY_WAIT_MS = 1000, LATENCY_RECHECK_MS = 3000;
const FALLBACK_MS = 1500; // шаг слушает, фильтр не сошёлся столько — сырой микрофон без гейта

function energyTail(buf, n) {
  let s = 0;
  for (let i = buf.length - n; i < buf.length; i++) s += buf[i] * buf[i];
  return s;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** maxDelayMs ворклета: задержка вывода + запас на комнату и разброс, 400…800 мс. */
const maxDelayFor = (ctx) => {
  const lat = (Number(ctx.outputLatency) || 0) + (Number(ctx.baseLatency) || 0);
  return Math.min(800, Math.max(400, Math.round(lat * 1000 + 250)));
};

export function createMic(ctx, deps = {}) {
  const now = deps.now ?? (() => performance.now());
  const setIv = deps.setInterval ?? ((f, ms) => setInterval(f, ms));
  // Без подавителя эха: режим «наушники» или звук идёт по кабелю со звуковой карты (эха в кабеле нет)
  const headphones = () => (deps.headphones?.() ?? false) || mic.input === 'cable';
  const blockSize = deps.blockSize ?? AEC_BLOCK;
  const postFilter = deps.aecPost !== false; // постфильтр по бинам: гейт и высота — по маскированному остатку
  const latencySamples = (LATENCY_BLOCKS + (postFilter ? 1 : 0)) * blockSize;
  const freshN = Math.min(2048, Math.round((INTERVAL_MS / 1000) * ctx.sampleRate));
  const pitchN = deps.pitchWin ?? AEC_PITCH_WIN;
  const subharm = deps.subharm ?? SUBHARM_THRESHOLD;
  const G = { gate: deps.gateDb ?? GATE_DB, pitch: deps.pitchGateDb ?? PITCH_GATE_DB, unpitched: deps.unpitchedDb ?? UNPITCHED_DB };
  const aecTimeout = deps.onsetTimeoutMs ?? AEC_ONSET_TIMEOUT_MS;
  const bus = createBus();
  const subs = { note: 0, onset: 0, level: 0 };
  let startPromise = null;
  let timer = null;
  let pending = null; // { t0, rms, last: freq|null, margin, appNote }
  let lastAttack = -Infinity; // время последней принятой атаки
  let rPrev = 0;
  let lastEmit = { t: -Infinity, freq: 0 };
  let listenOn = false, idleSince = null;
  let tuneOn = false, learnPosted = null, saveAfterTune = false;
  let uncSince = null, rawFallback = false; // запасной путь: с какого момента шаг слушает несошедшийся фильтр
  let node = null; // AudioWorkletNode «aec»
  let lastSaveAt = -Infinity;

  let lastFrame = null;
  const mic = {
    /** Копия последнего кадра без эха приложения — {buf, rate} (аккорды: core/chroma.js) или null. */
    frame: () => (lastFrame && !mic.muted ? { buf: lastFrame.slice(), rate: ctx.sampleRate } : null),
    state: 'off',
    muted: false,
    stream: null,
    /** Откуда звук: 'builtin' — микрофон по умолчанию, 'cable' — выбранный папой вход (звуковая карта),
     *  'fallback' — выбранный вход не найден, слушаем микрофон по умолчанию; null — ещё не запускали. */
    input: null,
    on(type, fn) {
      const off = bus.on(type, fn);
      if (type in subs) subs[type]++;
      let done = false;
      return () => { if (done) return; done = true; if (type in subs) subs[type]--; off(); };
    },
    /** Состояние эхоподавления: active — микрофон слушается через AEC; остальное присылает ворклет. */
    aec: { active: false, delayMs: null, erleDb: null, doubleTalk: false, converged: false, learning: true, restored: 'none', fallback: false },
    /** Кратко для проверки звука и папиной панели. */
    aecState() {
      const a = mic.aec;
      return { converged: a.active && a.converged, erleDb: a.erleDb, delayMs: a.delayMs, active: a.active, learning: a.learning, restored: a.restored, tuning: tuneOn, fallback: a.active && a.fallback };
    },
    /** Шаг слушает игру ребёнка (true): фильтр эха не учится. false — шаг больше не слушает. */
    listening(on) {
      const v = Boolean(on);
      idleSince = null;
      if (v === listenOn) return;
      listenOn = v;
      if (!v) { uncSince = null; setFallback(false); }
      syncLearn();
    },
    get isListening() { return listenOn; },
    /** Окно настройки (true): ребёнка попросили не играть, звучит голос / «вжух» / оркестр — фильтр учится, даже если
     *  уже сошёлся. false — окно кончилось: сошедшийся фильтр замирает и сохраняется. */
    tuning(on) {
      const v = Boolean(on);
      if (v === tuneOn) return;
      tuneOn = v;
      if (!v) saveAfterTune = true;
      syncLearn();
    },
    get isTuning() { return tuneOn; },
    /** Сохранить фильтр сейчас (если он сошёлся). → Promise<boolean>. */
    saveAec() { return requestSave(true); },
    mute() { mic.muted = true; pending = null; },
    unmute() { mic.muted = false; },
    start() {
      // после отказа или ошибки можно попробовать снова (кнопка «Включить микрофон»): иначе микрофон выключен до перезапуска
      if (mic.state === 'denied' || mic.state === 'unavailable') startPromise = null;
      startPromise ??= doStart();
      return startPromise;
    },
  };

  function post(m) { try { node?.port.postMessage(m); } catch { /* ignore */ } }
  /** Учится ли фильтр: никогда, пока шаг слушает; иначе — в окне настройки или пока не сошёлся. */
  function syncLearn() {
    const want = !listenOn && (tuneOn || !mic.aec.converged);
    mic.aec.learning = want;
    if (want === learnPosted) return;
    learnPosted = want;
    post({ type: 'learn', on: want });
  }
  function setFallback(on) {
    if (rawFallback === on) return;
    rawFallback = on;
    mic.aec.fallback = on;
    pending = null; // источник сменился: начатая атака и база уровня — от другого сигнала
    switched = true;
  }
  let switched = false;

  async function doStart() {
    let stream = null;
    try {
      const md = globalThis.navigator?.mediaDevices;
      if (!md?.getUserMedia) return (mic.state = 'unavailable');
      const audio = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      const id = deps.inputId?.() ?? null;
      try {
        stream = await md.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio });
        mic.input = id ? 'cable' : 'builtin';
      } catch (e) {
        // карту выдернули или её id сменился: слушаем микрофон по умолчанию, папа увидит «карта не найдена»
        if (!id || !(e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError')) throw e;
        stream = await md.getUserMedia({ audio });
        mic.input = 'fallback';
      }
      try { if (ctx.state !== 'running') await ctx.resume(); } catch { /* ignore */ }
      const src = ctx.createMediaStreamSource(stream);
      const raw = ctx.createAnalyser();
      raw.fftSize = 4096;
      src.connect(raw);
      mic.stream = stream;
      const aec = await connectAec(src);
      if (aec && headphones()) { aec.on = false; post({ type: 'enable', on: false }); }
      mic.aec.active = Boolean(aec && aec.on);
      const ana = { raw, buf: new Float32Array(raw.fftSize), aec };
      const detect = createOnsetDetector({ refractoryMs: 0, ...(aec && deps.onsetRatio ? { ratio: deps.onsetRatio } : {}) }); // пауза после атаки — только для принятых (см. tick)
      timer = setIv(() => tick(ana, detect), INTERVAL_MS);
      return (mic.state = 'ok');
    } catch (e) {
      try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      mic.stream = null;
      const name = e?.name;
      mic.error = name || String(e?.message || e || ''); // причина для папы: нет разрешения, занят другим приложением, не найден
      return (mic.state = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  }

  /** Ворклет AEC и его анализаторы; null — работаем по-старому (нет опоры, нет AudioWorklet или ошибка загрузки). */
  async function connectAec(src) {
    const Node = deps.AudioWorkletNode ?? globalThis.AudioWorkletNode;
    if (!deps.reference || !Node || !ctx.audioWorklet) return null;
    try {
      await ctx.audioWorklet.addModule(deps.workletUrl ?? new URL('../../worklets/aec-processor.js', import.meta.url).href);
      // сразу после запуска Android часто отдаёт outputLatency = 0: ждём настоящее значение (до секунды)
      const wait = deps.latencyWaitMs ?? LATENCY_WAIT_MS;
      for (let t = 0; t < wait && !(Number(ctx.outputLatency) > 0); t += 100) await sleep(100);
      let maxDelayMs = maxDelayFor(ctx);
      const seed = Number(deps.aecSeed?.()?.delayMs);
      const store = deps.aecStore ?? null;
      const saved = store ? await Promise.race([store.load(aecKey(ctx.sampleRate)), sleep(800).then(() => null)]) : null;
      const n = new Node(ctx, 'aec', {
        numberOfInputs: 2, numberOfOutputs: 2, outputChannelCount: [1, 1], channelCount: 1, channelCountMode: 'explicit',
        processorOptions: { maxDelayMs, blockSize, tailMs: 150, post: postFilter, delayMs: Number.isFinite(seed) && seed > 0 && seed < maxDelayMs ? seed : null },
      });
      node = n;
      src.connect(n, 0, 0);
      deps.reference.connect(n, 0, 1);
      const res = ctx.createAnalyser();
      res.fftSize = 4096;
      const echo = ctx.createAnalyser();
      echo.fftSize = GATE_WINDOW;
      n.connect(res, 0, 0);
      n.connect(echo, 1, 0);
      n.port.onmessage = (e) => onWorklet(e?.data);
      if (saved) post({ type: 'import', state: saved });
      learnPosted = null;
      syncLearn();
      // задержка вывода выросла (Bluetooth подключился позже) — ворклет пересоздаёт фильтр с бо́льшим запасом
      if (deps.latencyRecheck !== false) {
        setTimeout(() => {
          const m = maxDelayFor(ctx);
          if (m > maxDelayMs) { maxDelayMs = m; post({ type: 'reconfigure', maxDelayMs: m }); }
        }, deps.latencyRecheckMs ?? LATENCY_RECHECK_MS);
      }
      return { node: n, res, echo, resBuf: new Float32Array(res.fftSize), echoBuf: new Float32Array(echo.fftSize), on: true };
    } catch (e) {
      console.warn('AEC недоступен, микрофон без эхоподавления', e);
      node = null;
      return null;
    }
  }

  function onWorklet(m) {
    if (m?.type === 'state' && m.state) {
      const s = m.state;
      mic.aec.delayMs = Number.isFinite(s.delayMs) ? s.delayMs : null;
      mic.aec.erleDb = Number.isFinite(s.erleDb) ? s.erleDb : null;
      mic.aec.doubleTalk = Boolean(s.doubleTalk);
      const was = mic.aec.converged;
      mic.aec.converged = Boolean(s.converged);
      if (typeof s.restored === 'string') mic.aec.restored = s.restored;
      // сохраняем свежевыученное: в конце окна настройки или когда фильтр сошёлся сам (дальше он замрёт)
      const good = mic.aec.active && mic.aec.converged && mic.aec.erleDb >= SAVE_MIN_DB && !listenOn && !tuneOn;
      if (good && (saveAfterTune || (!was && learnPosted && now() - lastSaveAt >= SAVE_EVERY_MS))) { saveAfterTune = false; requestSave(false); }
      syncLearn();
    } else if (m?.type === 'snapshot') {
      const cb = saveWaiters.splice(0);
      const ok = Boolean(m.state && deps.aecStore);
      if (ok) deps.aecStore.save(aecKey(ctx.sampleRate), m.state).then((r) => cb.forEach((f) => f(r)), () => cb.forEach((f) => f(false)));
      else cb.forEach((f) => f(false));
    }
  }
  const saveWaiters = [];
  function requestSave(force) {
    if (!node || !deps.aecStore || !mic.aec.active) return Promise.resolve(false);
    if (!force && (saveWaiters.length || now() - lastSaveAt < 1000)) return Promise.resolve(false);
    lastSaveAt = now();
    return new Promise((resolve) => { saveWaiters.push(resolve); post({ type: 'export' }); });
  }

  /** Режим наушников включён/выключен (проверяем на каждом тике — отец может переключить в любой момент). */
  function syncMode(ana) {
    const a = ana.aec;
    if (!a) { mic.aec.active = false; return false; }
    const want = !headphones();
    if (want !== a.on) {
      a.on = want;
      post({ type: 'enable', on: want });
      pending = null;
      switched = true;
    }
    mic.aec.active = want;
    return want;
  }

  function tick(ana, detect) {
    if (ctx.state !== 'running') return;
    const aecOn = syncMode(ana);
    // запасной путь: шаг слушает, а фильтр не сошёлся FALLBACK_MS — сырой микрофон без гейта, пока не сойдётся
    if (aecOn && listenOn && !mic.aec.converged) {
      uncSince ??= now();
      if (now() - uncSince >= (deps.fallbackMs ?? FALLBACK_MS)) setFallback(true);
    } else { uncSince = null; setFallback(false); }
    const useAec = aecOn && !rawFallback; // остаток AEC с гейтом; иначе сырой микрофон
    const tuned = aecOn; // приёмы для звучащего фона (свежая атака, окно высоты, субгармоники) — и на запасном пути
    // забытый listening(true): ни одного подписчика онсетов и нот — значит, никто не слушает, фильтр снова учится
    if (listenOn && subs.onset === 0 && subs.note === 0) {
      idleSince ??= now();
      if (now() - idleSince >= AUTO_RELEASE_MS) mic.listening(false);
    } else idleSince = null;
    let buf, margin = Infinity, tMs = now();
    if (useAec) {
      const a = ana.aec;
      a.res.getFloatTimeDomainData(a.resBuf);
      a.echo.getFloatTimeDomainData(a.echoBuf);
      buf = a.resBuf;
      const er = energyTail(buf, GATE_WINDOW), ee = energyTail(a.echoBuf, GATE_WINDOW);
      margin = ee > 0 ? 10 * Math.log10((er + 1e-20) / ee) : Infinity;
      tMs -= (latencySamples / ctx.sampleRate) * 1000;
    } else {
      ana.raw.getFloatTimeDomainData(ana.buf);
      buf = ana.buf;
    }
    lastFrame = buf;
    const r = calcRms(buf);
    bus.emit('level', { rms: r });
    // детектор обновляем всегда, чтобы база не «залипала» во время приглушения. С AEC атаку ищем по свежей части
    // кадра (то, что пришло за этот тик): следующая нота, пока звенит предыдущая, иначе тонет в длинном окне
    const ra = tuned && deps.freshAttack !== false ? Math.sqrt(energyTail(buf, freshN) / freshN) : r;
    const attack = detect(ra, tMs) && ra > RISE * rPrev && !switched; // на тике смены источника скачок уровня — не атака
    rPrev = ra;
    switched = false;
    if (mic.muted) return;

    const gateOk = margin >= G.gate;
    // запасной путь: эхо в микрофоне есть, но оценки нет — высоту, совпавшую с нотой приложения, не принимаем вовсе
    const plMargin = rawFallback ? 0 : margin;
    // атака: только если гейт открыт (атака эха — не наша и паузу после атаки не занимает) и пауза прошла
    let newAttack = false;
    if (attack && gateOk && tMs - lastAttack >= REFRACTORY_MS) {
      if (pending) emitOnset(pending, pending.last, margin); // новая атака, пока прежняя не завершена: сначала прежняя
      pending = { t0: tMs, rms: r, last: null, margin, plMargin, appNote: false };
      lastAttack = tMs;
      newAttack = true;
    }

    let p = null, appNote = false;
    // высоту ищем, если гейт открыт — или если уже идёт чистая атака (ребёнок начал раньше, чем пришло эхо)
    if (r > NOTE_RMS && (gateOk || pending)) {
      // свежая атака с AEC: высоту ищем по последним pitchN отсчётам — в длинном кадре ещё звенит прежняя нота
      const pb = tuned && pending && pitchN < buf.length ? buf.subarray(buf.length - pitchN) : buf;
      p = detectPitch(pb, ctx.sampleRate);
      if (p && !(p.clarity > NOTE_CLARITY)) p = null;
      if (p && tuned && subharm) p = upFromSubharmonic(pb, p);
      if (!p) {
        const lw = bassWindow(buf, pb.length);
        p = bassPitch(lw);
        // и здесь «бас» может быть общим периодом смеси: ми 1-й струны поверх звенящего ми-баса приложения — период E2
        if (p && tuned && subharm) p = upFromSubharmonic(lw, p);
      }
      // нота приложения из динамика: решаем по запасу у атаки (к этому кадру эхо приложения могло догнать ребёнка)
      const mRef = pending ? pending.plMargin : plMargin;
      if (p && mRef < G.pitch && isAppNote(p.freq)) { p = null; appNote = true; }
    }
    if (p && gateOk) bus.emit('note', { ...noteFromFreq(p.freq), clarity: p.clarity, rms: r, tMs });
    deps.trace?.({ tMs, r, margin, attack, newAttack, p: p?.freq ?? null, appNote, pending: Boolean(pending) });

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
    } else if (!newAttack) {
      pending.last = null; // «2 кадра подряд»
    }
    if (tMs - pending.t0 >= (tuned ? aecTimeout : ONSET_TIMEOUT_MS)) {
      emitOnset(pending, null, margin);
      pending = null;
    }
  }

  function emitOnset(pd, freq, marginNow) {
    // к выдаче остаток утонул в эхе — это было эхо; но если у атаки запас был с избытком, эхо просто догнало ребёнка
    const m = Math.max(marginNow, pd.margin - EMIT_SLACK_DB);
    if (!freq && pd.margin < G.unpitched) return; // атака без высоты — только с большим запасом (эхо щелчка, остаток)
    deps.trace?.({ emit: true, t0: pd.t0, freq, marginNow, attackMargin: pd.margin, appNote: pd.appNote });
    if (m < (freq ? EMIT_PITCH_GATE_DB : EMIT_GATE_DB)) return;
    if (!freq && pd.appNote) return; // высота совпадала с нотой приложения — это она и была
    if (freq && (pd.plMargin ?? pd.margin) < G.pitch && isAppNote(freq)) return;
    // та же высота сразу после принятой ноты: остаток снова вырос (пришло эхо приложения) — это та же нота. Только
    // когда эхо есть (запас конечен): в наушниках, на сыром запасном пути и в тишине приложения это ребёнок бьёт
    // ту же струну быстро — каждая нота его
    if (freq && Number.isFinite(pd.margin) && lastEmit.freq && pd.t0 - lastEmit.t < DEDUPE_MS && Math.abs(1200 * Math.log2(freq / lastEmit.freq)) <= DEDUPE_CENTS) return;
    if (freq) lastEmit = { t: pd.t0, freq };
    bus.emit('onset', { tMs: pd.t0, freq, rms: pd.rms });
  }

  /** Кадр без верхов для повторного поиска баса: последние n отсчётов (без переходного начала фильтра). */
  let lpBuf = null;
  function bassWindow(buf, n) {
    if (lpBuf?.length !== buf.length) lpBuf = new Float32Array(buf.length);
    lowpass(buf, ctx.sampleRate, BASS_LP_HZ, lpBuf);
    return lpBuf.subarray(Math.max(LP_SETTLE, buf.length - n));
  }
  /** Высота баса по такому кадру; не бас (вне 75–135 Гц) или нечётко — null. */
  function bassPitch(w) {
    const q = detectPitch(w, ctx.sampleRate);
    return q && q.clarity > NOTE_CLARITY && q.freq >= BASS_MIN_HZ && q.freq <= BASS_MAX_HZ ? q : null;
  }

  /** В смеси двух нот (прежняя ещё звенит: соль 196 + ми 330) YIN берёт их общий период — 65 Гц; бывает и просто
   *  октава вниз. Кандидаты 2f…5f с почти такой же чёткой периодичностью: берём самый чёткий, а прежнюю (звенящую)
   *  ноту — только если других нет. */
  function upFromSubharmonic(pb, p) {
    let best = null, bestPrev = null;
    for (let k = 2; k <= 5; k++) {
      const f = p.freq * k;
      if (f > 1100) break;
      const q = detectPitch(pb, ctx.sampleRate, { minFreq: f * 0.97, maxFreq: Math.min(1200, f * 1.03), threshold: subharm });
      if (!q || Math.abs(1200 * Math.log2(q.freq / f)) > 40) continue;
      const isPrev = lastEmit.freq > 0 && Math.abs(1200 * Math.log2(q.freq / lastEmit.freq)) <= DEDUPE_CENTS;
      if (isPrev) { if (!bestPrev || q.clarity > bestPrev.clarity) bestPrev = q; } else if (!best || q.clarity > best.clarity) best = q;
    }
    const q = best ?? bestPrev;
    return q ? { freq: q.freq, clarity: q.clarity } : p;
  }

  /** Звучит ли сейчас в микрофоне нота приложения той же высоты (±40 центов). */
  function isAppNote(freq) {
    const log = deps.playlog;
    if (!log || !(freq > 0) || !Number.isFinite(ctx.currentTime)) return false;
    const t = ctx.currentTime - latencySamples / ctx.sampleRate;
    const d = mic.aec.delayMs;
    return d == null
      ? log.matches(freq, t, UNKNOWN_DELAY_SEC, UNKNOWN_SLACK_SEC)
      : log.matches(freq, t, d / 1000, PLAYLOG_SLACK_SEC);
  }

  return mic;
}

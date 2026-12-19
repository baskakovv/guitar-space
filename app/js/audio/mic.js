// Микрофон: события note / onset / level. Анализ — AnalyserNode + setInterval(30 мс).
// onset — щипок: его находит и называет «ухо» (core/ear.js) по новому звуку в спектре; тик отдаёт ему снимок последних
// 0,7 с, поэтому занятый экран (тик опоздал) щипков не теряет. mic.expect(fn) — шаг говорит, какие ноты ждёт.
// note — высота, которая тянется сейчас (тюнер, пение, проверка струн): YIN по последним 85 мс, только если есть подписчики.
// С deps.reference (мастер-шина приложения) микрофон идёт через ворклет «aec»: вход 0 — микрофон, вход 1 — всё, что
// играет приложение. Анализируется выход 0 — микрофон без эха (после маски по бинам); выход 1 — оценка остаточного
// эха: ухо вычитает её в каждой частоте, а на частотах звучащих нот приложения (playlog) — с запасом. Щипок без высоты
// (хлопок) — только при скачке громкости и запасе над эхом UNPITCHED_DB; note — при GATE_DB (нота приложения — PITCH_GATE_DB).
// В режиме «наушники» (или без AudioWorklet) — сырой путь, эха нет.
// deps.trace(row) — отладочный крючок (выдача онсетов) для стендов и скриптов разбора; в приложении не задан.
//
// Когда фильтр учится: только в «окнах настройки» — mic.tuning(true) («Аккордий настраивает уши», фаза «слушаю эхо»
// проверки звука) — или пока он ещё не сошёлся. Сошедшийся фильтр вне окон заморожен: ребёнок с гитарой в руках
// играет и между шагами (пока Аккордий говорит), и обучение на гитаре портит фильтр. mic.listening(true) — шаг слушает
// игру ребёнка: фильтр не учится никогда (вешает это общий listen() шагов, steps/mic-util.js). Если слушать некому
// (нет подписчиков onset/note) дольше AUTO_RELEASE_MS, listening снимается сам.
// Запасной путь: шаг слушает, а фильтр не сошёлся дольше FALLBACK_MS (наушники при выключенном переключателе — эха
// нет и сходиться не на чем; очень тихо; фильтр сброшен сторожем) — читаем сырой микрофон, а ноту, которую сейчас играет
// само приложение, ухо не засчитывает (blind), пока фильтр снова не сойдётся. Иначе осторожный гейт глушит всё.
// Фильтр сохраняется (deps.aecStore) в конце окна настройки, если он хорошо работает; при старте — восстанавливается
// (ворклет проверит его первую секунду звука) и стартует с задержки прошлой проверки (deps.aecSeed).
import { detectPitch, lowpass, rms as calcRms } from '../core/pitch.js';
import { createOnsetDetector } from '../core/onset.js';
import { createEar } from '../core/ear.js';
import { AEC_BLOCK } from '../core/aec.js';
import { createBus, noteFromFreq } from './mic-bus.js';
import { aecKey } from '../store/aec-store.js';

const INTERVAL_MS = 30;
const FRAME = 4096; // кадр высоты, уровня и frame()
const EAR_WIN = 32768; // снимок для уха (0,7 с): щипок, звук до него и после, запас на опоздавший на полсекунды тик
const NOTE_CLARITY = 0.85;
// тюнер (mic.tail): высоту ведём по затухающему хвосту почти до тишины. Верхний предел порога ниже обычного: пока струна
// долго звенит, оценка «тишины комнаты» подрастает вместе с ней, и обычный порог (до NOTE_RMS) обрывал хвост раньше времени
const TAIL_CLARITY = 0.75, TAIL_OVER_NOISE = 1.6, TAIL_RMS_MIN = 0.0005, TAIL_RMS = 0.002;
const NOTE_RMS = 0.008, NOTE_RMS_MIN = 0.0012, NOTE_OVER_NOISE = 4; // порог высоты — от шума комнаты (микрофон планшета без усиления тихий), но не выше прежнего
// Бас (6-я и 5-я струны): основной тон маленький микрофон почти не берёт, а обертоны толстой струны «растянуты» — период
// по сырому кадру не повторяется точно (чёткость < NOTE_CLARITY). Тогда второй поиск по кадру без верхов (ФНЧ), и только бас.
const BASS_LP_HZ = 500;
const BASS_MIN_HZ = 75; // ниже ми 6-й струны (82 Гц) — это общий период двух звенящих нот, а не струна
const BASS_MAX_HZ = 135; // до́ 3-го лада 5-й струны (131 Гц)
const LP_SETTLE = 256; // начало отфильтрованного кадра — переходный процесс фильтра
const SUBHARM_THRESHOLD = 0.35; // YIN взял 2–5 периодов вместо одного: на kf периодичность почти такая же

const GATE_DB = 12; // остаток выше оценки эха (после маски по бинам) — это ребёнок
const PITCH_GATE_DB = 15; // а если высота совпала с нотой приложения — нужен запас больше
const UNPITCHED_DB = 15; // щипок без высоты (хлопок) — тоже с запасом больше (эхо щелчка, просочившийся остаток)
const LOUD_RMS = 0.01, LOUD_RMS_MIN = 0.0015, LOUD_OVER_NOISE = 8; // хлопок: порог громкости от шума комнаты, не выше прежнего
const LOUD_NEAR_MS = 90; // хлопок: скачок громкости рядом с тем, что нашло ухо
const DEDUPE_MS = 250, DEDUPE_CENTS = 50; // пока звучит приложение: повторная «атака» той же высоты сразу после принятой — это та же нота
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
  const subharm = deps.subharm ?? SUBHARM_THRESHOLD;
  const ear = createEar({ sampleRate: ctx.sampleRate, tune: deps.earTune });
  const bus = createBus();
  const subs = { note: 0, onset: 0, level: 0 };
  let startPromise = null;
  let timer = null;
  let expecting = null; // () → midi[] | null — какие ноты ждёт шаг
  let loud = []; // недавние скачки громкости {t, margin}: без них щипок без высоты — не хлопок
  let deafTo = -Infinity; // щипки до этого отсчёта были при заглушённом микрофоне
  let floor = null; // тихий уровень комнаты
  /** Порог громкости: в k раз выше шума комнаты, в пределах lo…hi. */
  const overNoise = (lo, k, hi) => Math.min(hi, Math.max(lo, k * (floor ?? hi)));
  let lastEmit = { t: -Infinity, freq: 0 };
  let listenOn = false, idleSince = null;
  let tuneOn = false, learnPosted = null, saveAfterTune = false;
  let uncSince = null, rawFallback = false; // запасной путь: с какого момента шаг слушает несошедшийся фильтр
  let node = null; // AudioWorkletNode «aec»
  let lastSaveAt = -Infinity;

  let lastFrame = null;
  let tailOn = false;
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
    /** Шаг ждёт ноты: fn() → [midi, …] или null. Решает спорные случаи (задели соседнюю струну, октава). → отписка. */
    expect(fn) { expecting = fn; return () => { if (expecting === fn) expecting = null; }; },
    /** Тюнер: true — порог высоты ниже, стрелка ведёт струну почти до тишины (выбросы отсеивает логика тюнера). */
    tail(on) { tailOn = Boolean(on); },
    mute() { mic.muted = true; },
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
    switched = true; // источник сменился: звук «до» — от другого сигнала
  }
  let switched = false;

  /** Поток входа: выбранная папой карта ('cable') или микрофон по умолчанию ('builtin'); карты нет — 'fallback'. */
  async function openStream(md) {
    const audio = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    const id = deps.inputId?.() ?? null;
    try {
      return { stream: await md.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio }), input: id ? 'cable' : 'builtin' };
    } catch (e) {
      // карты нет (не вставлена, ещё не определилась, выдернули): слушаем микрофон по умолчанию, папа увидит «карта не найдена»
      if (!id || !(e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError')) throw e;
      return { stream: await md.getUserMedia({ audio }), input: 'fallback' };
    }
  }

  // Вход меняется на ходу: карту вставили после запуска (смена устройств, пока слушаем запасной микрофон) — переходим
  // на неё; дорожка кончилась (карту выдернули, система забрала микрофон) — открываем заново, а не молчим до перезапуска.
  let source = null, rawAn = null, reopening = null;
  const stopStream = (st) => { try { st?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ } };
  const trackOf = (st) => st?.getAudioTracks?.()[0] ?? null;
  function watch(stream) {
    trackOf(stream)?.addEventListener?.('ended', () => { if (mic.stream === stream) reopen(); });
  }
  function reopen() {
    const md = globalThis.navigator?.mediaDevices;
    if (!md?.getUserMedia || reopening) return reopening;
    reopening = (async () => {
      try {
        const next = await openStream(md);
        const alive = trackOf(mic.stream)?.readyState !== 'ended';
        if (next.input === mic.input && alive) { stopStream(next.stream); return; } // ничего не изменилось
        const src = ctx.createMediaStreamSource(next.stream);
        src.connect(rawAn);
        if (node) src.connect(node, 0, 0);
        try { source?.disconnect(); } catch { /* ignore */ }
        stopStream(mic.stream);
        source = src; mic.stream = next.stream; mic.input = next.input;
        floor = null; lastFrame = null; switched = true; // другой вход: свой шум, звук «до» — от прежнего
        watch(next.stream);
      } catch (e) { console.warn('микрофон: не открылся заново', e); } finally { reopening = null; }
    })();
    return reopening;
  }

  async function doStart() {
    let stream = null;
    try {
      const md = globalThis.navigator?.mediaDevices;
      if (!md?.getUserMedia) return (mic.state = 'unavailable');
      const opened = await openStream(md);
      stream = opened.stream;
      mic.input = opened.input;
      try { if (ctx.state !== 'running') await ctx.resume(); } catch { /* ignore */ }
      const src = ctx.createMediaStreamSource(stream);
      const raw = ctx.createAnalyser();
      raw.fftSize = EAR_WIN;
      src.connect(raw);
      mic.stream = stream;
      source = src; rawAn = raw;
      watch(stream);
      md.addEventListener?.('devicechange', () => { if (mic.input === 'fallback' && mic.state === 'ok') reopen(); });
      const aec = await connectAec(src);
      if (aec && headphones()) { aec.on = false; post({ type: 'enable', on: false }); }
      mic.aec.active = Boolean(aec && aec.on);
      const ana = { raw, buf: new Float32Array(raw.fftSize), aec };
      const detect = createOnsetDetector({ refractoryMs: 0, minRms: () => overNoise(LOUD_RMS_MIN, LOUD_OVER_NOISE, LOUD_RMS) });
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
      res.fftSize = EAR_WIN;
      const echo = ctx.createAnalyser();
      echo.fftSize = EAR_WIN;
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
    const useAec = aecOn && !rawFallback; // остаток AEC с оценкой эха; иначе сырой микрофон
    // забытый listening(true): ни одного подписчика онсетов и нот — значит, никто не слушает, фильтр снова учится
    if (listenOn && subs.onset === 0 && subs.note === 0) {
      idleSince ??= now();
      if (now() - idleSince >= AUTO_RELEASE_MS) mic.listening(false);
    } else idleSince = null;
    const t = now(), nowS = Math.round(Number.isFinite(ctx.currentTime) ? ctx.currentTime * ctx.sampleRate : (t * ctx.sampleRate) / 1000);
    let snap, echo = null, margin = Infinity, tMs = t;
    if (useAec) {
      const a = ana.aec;
      a.res.getFloatTimeDomainData(a.resBuf);
      a.echo.getFloatTimeDomainData(a.echoBuf);
      snap = a.resBuf; echo = a.echoBuf;
      const er = energyTail(snap, GATE_WINDOW), ee = energyTail(echo, GATE_WINDOW);
      margin = ee > 0 ? 10 * Math.log10((er + 1e-20) / ee) : Infinity;
      tMs -= (latencySamples / ctx.sampleRate) * 1000;
    } else {
      ana.raw.getFloatTimeDomainData(ana.buf);
      snap = ana.buf;
    }
    const buf = snap.subarray(snap.length - FRAME);
    lastFrame = buf;
    const r = calcRms(buf);
    if (r > 0) floor = floor === null ? r : r < floor ? r : floor + 0.002 * (r - floor);
    bus.emit('level', { rms: r });
    // скачок громкости по свежей части кадра: им подтверждаются хлопки (щипок без высоты)
    const jump = detect(Math.sqrt(energyTail(snap, freshN) / freshN), tMs) && !switched;
    if (jump) { loud.push({ t: tMs, margin }); if (loud.length > 12) loud.shift(); }

    if (switched) { ear.reset(); switched = false; }
    let hint = null;
    try { hint = expecting?.() ?? null; } catch { /* шаг уже закрылся */ }
    const found = ear.feed(snap, echo, nowS, { hint, app: aecOn ? appAt : null, blind: rawFallback });
    if (mic.muted) { deafTo = nowS; return; }
    for (const e of found) if (e.at > deafTo) onset(e, tMs - ((nowS - e.at) / ctx.sampleRate) * 1000, r, margin);

    if (subs.note === 0 || margin < GATE_DB) return;
    if (!(r > (tailOn ? overNoise(TAIL_RMS_MIN, TAIL_OVER_NOISE, TAIL_RMS) : overNoise(NOTE_RMS_MIN, NOTE_OVER_NOISE, NOTE_RMS)))) return;
    let p = detectPitch(buf, ctx.sampleRate);
    if (p && !(p.clarity > (tailOn ? TAIL_CLARITY : NOTE_CLARITY))) p = null;
    if (p && aecOn && subharm) p = upFromSubharmonic(buf, p);
    if (!p) {
      const lw = bassWindow(buf, buf.length);
      p = bassPitch(lw);
      // и здесь «бас» может быть общим периодом смеси: ми 1-й струны поверх звенящего ми-баса приложения — период E2
      if (p && aecOn && subharm) p = upFromSubharmonic(lw, p);
    }
    // эхо в микрофоне есть, а оценки нет (запасной путь) — высоту ноты приложения не принимаем вовсе
    if (p && (rawFallback ? 0 : margin) < PITCH_GATE_DB && isAppNote(p.freq)) p = null;
    if (p) bus.emit('note', { ...noteFromFreq(p.freq), clarity: p.clarity, rms: r, tMs });
  }

  /** Щипок от уха: at → время события; хлопок — только громкий, повтор той же ноты под звук приложения — её же эхо. */
  function onset(e, tMs, r, marginNow) {
    const jump = loud.find((x) => Math.abs(x.t - tMs) <= LOUD_NEAR_MS);
    if (!e.freq && !(jump && jump.margin >= UNPITCHED_DB)) return;
    const again = e.freq && (rawFallback || Number.isFinite(marginNow)) && lastEmit.freq
      && tMs - lastEmit.t < DEDUPE_MS && Math.abs(1200 * Math.log2(e.freq / lastEmit.freq)) <= DEDUPE_CENTS;
    if (again) return;
    if (e.freq) lastEmit = { t: tMs, freq: e.freq };
    deps.trace?.({ emit: true, t0: tMs, freq: e.freq, strength: e.strength, score: e.score });
    bus.emit('onset', { tMs, freq: e.freq, rms: r });
  }

  /** Частоты нот приложения, которые слышны в микрофоне у щипка (отсчёт at). */
  function appAt(at) {
    const log = deps.playlog;
    if (!log?.activeAt) return [];
    const d = mic.aec.delayMs, t = at / ctx.sampleRate + 0.05 - (rawFallback ? 0 : latencySamples / ctx.sampleRate);
    return (d == null ? log.activeAt(t, UNKNOWN_DELAY_SEC, UNKNOWN_SLACK_SEC) : log.activeAt(t, d / 1000, PLAYLOG_SLACK_SEC)).map((x) => x.freq);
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

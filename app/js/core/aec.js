// Своё эхоподавление (AEC) для «Аккордия». Чистое ядро без Web Audio: его импортирует AudioWorklet и тесты.
//
// Схема (по мотивам Speex MDF, с упрощениями под наш случай):
// • Опора (всё, что приложение выводит через мастер-шину) задерживается на Dref отсчётов ≈ найденная задержка − запас
//   (10 мс). Задержку ищет GCC-PHAT (delay-est.js). При смене задержки веса основного фильтра сдвигаются точно (через время);
//   эта работа (≈3P БПФ) размазана по нескольким блокам, пока фильтр выдаёт выход по старому выравниванию.
// • Блочный частотный NLMS с разбиением (PBFDAF/MDF, overlap-save, блок B, БПФ 2B, P разбиений ≈ 160 мс хвоста).
//   Шаг нормирован по мощности опоры в бине с регуляризацией 0,3·средней (+ абсолютный пол); бины, которые опора
//   последние ~2 с почти не возбуждает (на 30 дБ ниже самого громкого), не учатся вовсе — узкополосная опора
//   (колокольчик, щелчки) не раскачивает фильтр в «пустых» бинах.
// • Два фильтра: фоновый учится, основной даёт выход и только копируется из фонового, если тот стабильно лучше.
//   Остаток громче микрофона 3 блока подряд — основной фильтр «расходится»: берём фоновый или обнуляем (гейт осторожен).
// • Шаг слушает игру ребёнка (setLearning(false), mic.listening): фильтр, ERLE, «сломан», задержка — всё заморожено.
//   Комната за шаг не меняется, а ребёнок играет как раз на долю, вместе со звуком приложения: учиться тут нельзя.
// • «Двойной разговор» вне шагов: остаток намного больше ожидаемого по последней ERLE → адаптация замирает (проверка
//   не отключается, когда ERLE падает). Блоки с «новым звуком» опоры не входят в оценки ERLE.
// • Выход echo — оценка ОСТАТОЧНОГО эха для гейта в mic.js. Пока фильтр не сошёлся или «сломан» (задержка прыгнула,
//   громкость изменилась), echo = сам остаток, пока звучит опора: гейт тогда ничего не пропускает.
// • exportState/importState: веса и задержка между запусками; восстановленный фильтр «на испытании» первую секунду звука
//   приложения — ERLE < 6 дБ → выбрасываем и учимся заново.
//
// Работа одного блока разбита на 4 стадии (step(0..3)), чтобы ворклет делал по одной стадии за квант 128 отсчётов.
// После создания память не выделяется (кроме exportState — по запросу).
import { createRealFFT } from './fft.js';
import { createDelayTracker } from './delay-est.js';

export const AEC_STAGES = 4;
/** Блок по умолчанию: 256 отсчётов (5,3 мс при 48 кГц) — вдвое чаще обновления, чем 512, и вдвое меньше задержка. */
export const AEC_BLOCK = 256;
/** Параметры по умолчанию (createAec({tune}) меняет их для опытов и dev/aec.html). */
export const AEC_DEFAULTS = Object.freeze({
  MARGIN_MS: 10, // опора задерживается на (задержка − запас): фильтр видит и «до» прямого звука (ошибка оценки до ±6 мс)
  REALIGN_TOL_MS: 3, // задержка ушла дальше этого от «запаса» — сдвигаем опору (с точностью до отсчёта)
  REALIGN_FFTS: 8, // столько БПФ работы сдвига за блок (остальное — в следующих блоках)
  ACTIVE: 1e-6, // энергия опоры на отсчёт: −60 dBFS — ниже опора «молчит»
  STEP: 0.7, // шаг NLMS (доля ошибки, убираемая за блок)
  NORM_REG: 0.3, // регуляризация нормировки: доля средней по бинам мощности опоры (тихие бины не раскачивают фильтр)
  REG_FLOOR_DBFS: -50, // и не меньше мощности белого шума этого уровня
  EXCITE_DB: 50, // бин учится, только если опора в нём за ~2 с не тише самого громкого бина на столько
  EXCITE_TAU_S: 2,
  PROP_FLOOR: 0.1, // доля максимального веса, которую получает каждое разбиение (IPNLMS)
  CONSTRAIN_PER_BLOCK: 1, // сколько разбиений, кроме нулевого, ограничивать за блок (по очереди, AUMDF)
  PRE_GUARD_MS: 6, // эхо не приходит раньше измеренной задержки: отводы раньше (задержка − 6 мс) обнуляются
  DT_RATIO: 8, // остаток в 8 раз (9 дБ) больше обычного для этого фильтра → ребёнок играет, фильтр не учится
  BROKEN_RATIO: 1.12, // остаток больше микрофона: фильтр «добавляет» эхо, которого нет
  CORR_BROKEN: 0.5, // остаток почти целиком повторяет оценку эха: изменилась громкость или путь
  DIVERGE_BLOCKS: 3, // остаток громче микрофона (на DIVERGE_DB) столько окон подряд — основной фильтр расходится
  DIVERGE_WIN_MS: 40, // окно сравнения (короче — ловит обычные хвосты нот и начало обучения)
  DIVERGE_DB: 3,
  GATE_SAFETY: 1.41, // +3 дБ к оценке остаточного эха для гейта
  GATE_FLOOR: 1e-3, // гейт не верит в подавление лучше −30 дБ
  CONVERGED_DB: 10, // ERLE, после которой гейт переходит с осторожного режима на оценку остаточного эха
  CONVERGED_MIN_S: 0.5, // … но не раньше, чем фильтр проучился столько секунд (первые слоги речи — ещё не комната)
  READY_DB: 8, // быстрая ERLE выше — фильтр заработал: с этого момента ищем «двойной разговор» (навсегда, до сброса)
  BROKEN_HOLD_S: 0.3,
  BROKEN_FROZEN_S: 0.05, // фильтр заморожен (шаг слушает): «сломан» столько подряд — гейт осторожен
  PROBATION_S: 0.5, // восстановленный фильтр проверяем столько секунд звука приложения (гейт пока осторожен)
  PROBATION_DB: 6, // ERLE ниже — восстановленный фильтр не подходит (другая комната, другая громкость)
  NOVELTY_RATIO: 4, // энергия опоры у прямого звука выросла в 4 раза (6 дБ) против недавней — пришёл новый звук
  NOVELTY_HOLD_MS: 150, // столько после нового звука опоры: ERLE не меряем, «двойной разговор» не ищем, гейт осторожнее
  NOVELTY_BOOST: 4, // во столько раз (по энергии) гейт поднимает оценку остаточного эха на новом звуке
  NOVELTY_EXEMPT: true, // на новом звуке опоры не искать «двойной разговор»
  NOVELTY_GUARD: 4, // на новом звуке бин учится в полную силу, только если остаток в нём не больше 4× возможного эха
  // постфильтр для анализа (post: true): граница остаточного эха по бинам и маска
  RES_LEARN: 0.04, // насколько бин «выучен» за блок полного возбуждения (доля невыученного убывает так)
  RES_U_SAFE: 2, // запас к эху невыученных бинов (средняя передача комнаты по выученным бинам × это)
  RES_KAPPA: 0.025, // доля всей оценки эха, которая всегда остаётся в знаменателе гейта (−16 дБ)
  RES_BETA: 1, // маска: бин проходит настолько, насколько он громче своей границы эха (× это)
  RES_GP_EVERY: 16, // пересчёт передачи комнаты по разбиениям — раз в столько блоков
  RES_ERLE_TAU_S: 2, // ERLE по бинам (чистые блоки): граница эха не ниже того, что бин реально даёт
  RES_TONE_RATIO: 4, // новый тон опоры: пик в бине (×4 к соседям через бин) и ×4 к недавнему максимуму бина …
  RES_TONE_HOLD_S: 0.5, // … столько секунд граница эха в бине — доля RES_TONE_FRAC полного эха: фильтр, выученный на
  RES_TONE_FRAC: 1, //    соседней частоте (частичный тон другого колокольчика), этот тон гасит плохо
  RES_TONE_MEM_S: 0.7, // память «недавнего максимума»
});

export function createAec({ sampleRate = 48000, blockSize = AEC_BLOCK, partitions, maxDelayMs = 400, tailMs = 150, delayMs = null, trackDelay = true, post = false, tune = {} } = {}) {
  const T = { ...AEC_DEFAULTS, ...tune };
  const {
    MARGIN_MS, REALIGN_TOL_MS, REALIGN_FFTS, ACTIVE, STEP, NORM_REG, REG_FLOOR_DBFS, EXCITE_DB, EXCITE_TAU_S, PROP_FLOOR,
    CONSTRAIN_PER_BLOCK, PRE_GUARD_MS, DT_RATIO, BROKEN_RATIO, CORR_BROKEN, DIVERGE_BLOCKS, DIVERGE_WIN_MS, DIVERGE_DB, GATE_SAFETY, GATE_FLOOR,
    CONVERGED_DB, CONVERGED_MIN_S, READY_DB, BROKEN_HOLD_S, BROKEN_FROZEN_S, PROBATION_S, PROBATION_DB, NOVELTY_RATIO, NOVELTY_HOLD_MS, NOVELTY_BOOST,
    NOVELTY_GUARD, NOVELTY_EXEMPT, RES_LEARN, RES_U_SAFE, RES_KAPPA, RES_BETA, RES_GP_EVERY, RES_ERLE_TAU_S,
    RES_TONE_RATIO, RES_TONE_HOLD_S, RES_TONE_FRAC, RES_TONE_MEM_S,
  } = T;
  const sr = sampleRate;
  const B = blockSize, N = 2 * B, K = B + 1;
  const P = partitions ?? Math.ceil(((tailMs + MARGIN_MS) * sr) / 1000 / B) + 1;
  const maxDref = Math.ceil((maxDelayMs * sr) / 1000); // опору можно задержать до maxDelayMs (с точностью до отсчёта)
  const L = maxDref + (P + 3) * B; // кольцо сырой опоры во времени
  const S = Math.ceil(L / B) + 1; // кольцо энергий сырых блоков (есть ли вообще звук приложения)
  const SX = P + 1; // кольцо спектров выровненной опоры
  const fft = createRealFFT(N);
  const tracker = createDelayTracker({ sampleRate: sr, maxDelayMs });
  const blk = (sec) => Math.max(1, Math.round((sec * sr) / B));
  const marginS = (MARGIN_MS * sr) / 1000, tolS = (REALIGN_TOL_MS * sr) / 1000;
  const regFloor = N * Math.pow(10, REG_FLOOR_DBFS / 10); // мощность бина у белого шума REG_FLOOR_DBFS
  const exciteRatio = Math.pow(10, -EXCITE_DB / 10);
  const aX = Math.exp(-B / (EXCITE_TAU_S * sr));
  const divWin = blk(DIVERGE_WIN_MS / 1000), divRatio = Math.pow(10, DIVERGE_DB / 10);
  const forgetS = (20 * sr) / 1000; // сдвиг опоры больше 20 мс — выученное не в счёт

  // два кольца спектров: рабочее и «теневое» (его заполняет сдвиг опоры, потом они меняются местами)
  let XR = new Float64Array(SX * K), XI = new Float64Array(SX * K), XE = new Float64Array(SX);
  let XR2 = new Float64Array(SX * K), XI2 = new Float64Array(SX * K), XE2 = new Float64Array(SX);
  const RE = new Float64Array(S);
  const xring = new Float64Array(L), hbuf = new Float64Array(P * B);
  const WfR = new Float64Array(P * K), WfI = new Float64Array(P * K);
  const WbR = new Float64Array(P * K), WbI = new Float64Array(P * K);
  const WgR = new Float64Array(P * K), WgI = new Float64Array(P * K); // последний «хороший» отклик (для смены задержки)
  const WsR = new Float64Array(P * K), WsI = new Float64Array(P * K); // сдвинутый основной фильтр (во время сдвига опоры)
  const xCur = new Float64Array(B);
  const d = new Float64Array(B);
  const frame = new Float64Array(N), tbuf = new Float64Array(N);
  const YR = new Float64Array(K), YI = new Float64Array(K);
  const yf = new Float64Array(B), yb = new Float64Array(B), ef = new Float64Array(B), eb = new Float64Array(B);
  const out = new Float64Array(B), echo = new Float64Array(B), ygate = new Float64Array(B);
  const ER = new Float64Array(K), EI = new Float64Array(K), power = new Float64Array(K), mu = new Float64Array(K);
  const xslow = new Float64Array(K); // мощность опоры по бинам за ~2 с: какие бины она вообще возбуждает
  const prop = new Float64Array(P);
  // постфильтр: окно sqrt-Hann (анализ и синтез, перекрытие 50 %), истории блоков, спектры кадра, хвосты сложения
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = Math.sin((Math.PI * (i + 0.5)) / N);
  const eHist = new Float64Array(B), yHist = new Float64Array(B), dHist = new Float64Array(B), fA = new Float64Array(N);
  const CR = new Float64Array(K), CI = new Float64Array(K);
  const bNum = new Float64Array(K), bDen = new Float64Array(K); // ERLE по бинам: микрофон / остаток (чистые блоки)
  const aB = Math.exp(-B / (RES_ERLE_TAU_S * sampleRate));
  const sxK = new Float64Array(K); // прогноз полного эха по бинам: Σ_p gp·|X_p|²
  let cleanBlk = false;
  const toneMax = new Float64Array(K), toneHold = new Int32Array(K); // недавний максимум опоры в бине; удержание «нового тона»
  const aT = Math.exp(-B / (RES_TONE_MEM_S * sampleRate));
  const AR = new Float64Array(K), AI = new Float64Array(K), BR = new Float64Array(K), BI = new Float64Array(K);
  const olaO = new Float64Array(B), olaE = new Float64Array(B), pfOut = new Float64Array(B), pfEcho = new Float64Array(B);
  const unl = new Float64Array(K); // доля невыученного в бине: 1 — фильтр этот бин не знает, 0 — выучен
  const gp = new Float64Array(P); // средняя передача комнаты разбиения p по выученным бинам
  let gpAge = 0;

  const R_DC = 1 - (2 * Math.PI * 20) / sr;
  const lam = Math.exp(-B / (0.5 * sr)); // ERLE: постоянная времени 0,5 с
  const lamF = Math.exp(-B / (0.15 * sr)); // быстрая ERLE (готовность фильтра, снимок)
  const eps = N * 1e-10;

  let dcMx, dcMy, dcRx, dcRy, Dref, nb, saturated, rr;
  let Davg1, Davg2, Dvar1, Dvar2, sumAdapt, ready, erleNum, erleDen, fNum, fDen, erleFast;
  let everConverged, brokenCnt, brokenHold, dtHang, gPrev, actPrev, enabled = true, learning = true;
  let refSlow, novelty, erleLin, goodValid, divCnt, diverged, dvF = 0, dvE = 0, dvD = 0, dvN = 0;
  let probation, probNum, probDen, cleanCnt;
  let Sff, See, Sdd, Syf, Syb, Sey, Sxx, refActive, refAny, frozen, noiseE, spanE = 0;
  // сдвиг опоры по частям: 0 — нет; 1 — обратные БПФ основного фильтра; 2 — прямые после сдвига; 3 — теневые спектры
  let rjPhase = 0, rjIdx = 0, rjDref = 0, rjLo = 0, rjHi = 0;

  const state = { delayMs: null, erleDb: null, doubleTalk: false, converged: false, offsetMs: 0, confidence: 0, learning: true, restored: 'none' };
  // подробности последнего блока (для dev/aec.html и отладки); только числа, без выделений памяти
  const debug = { Sdd: 0, Sff: 0, Syf: 0, See: 0, copied: false, resetBg: false, broken: false, dt: false, ready: false, erleFast: 0, frozen: false, mode: 0, novelty: 0, erleLin: 1, diverged: 0, realigning: false, unl, gp };

  function resetFilters() {
    WfR.fill(0); WfI.fill(0); WbR.fill(0); WbI.fill(0);
    Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
    sumAdapt = 0; ready = false;
    erleNum = 0; erleDen = 0; everConverged = false; fNum = 0; fDen = 0; erleFast = 0;
    brokenCnt = 0; brokenHold = 0; dtHang = 0; divCnt = 0; dvF = dvE = dvD = 0; dvN = 0;
    gPrev = 0; actPrev = 0; refSlow = 0; novelty = 0; erleLin = 1; goodValid = false;
    probation = 0; probNum = 0; probDen = 0; cleanCnt = 0;
    WgR.fill(0); WgI.fill(0);
    unl.fill(1); gp.fill(0); gpAge = RES_GP_EVERY; // первый же блок после схождения считает передачу комнаты
    bNum.fill(0); bDen.fill(0);
    initProp();
  }

  /** Фильтр (веса) остаётся, но «сошёлся», ERLE, выученные бины — заново. */
  function forgetConvergence() {
    ready = false; sumAdapt = 0; everConverged = false; cleanCnt = 0;
    erleNum = erleDen = 0; erleLin = 1; fNum = fDen = 0; erleFast = 0; goodValid = false;
    if (probation > 0) { probation = 0; state.restored = 'discarded'; } // восстановленный фильтр не из этой комнаты
    unl.fill(1); gp.fill(0); gpAge = RES_GP_EVERY; bNum.fill(0); bDen.fill(0);
  }

  function reset() {
    XR.fill(0); XI.fill(0); XE.fill(0); XR2.fill(0); XI2.fill(0); XE2.fill(0);
    RE.fill(0); xring.fill(0); xCur.fill(0); power.fill(0); xslow.fill(0);
    eHist.fill(0); yHist.fill(0); dHist.fill(0); toneMax.fill(0); toneHold.fill(0); olaO.fill(0); olaE.fill(0); pfOut.fill(0); pfEcho.fill(0);
    dcMx = dcMy = dcRx = dcRy = 0;
    Dref = 0; nb = 0; saturated = 0; rr = 1; noiseE = B * 1e-7; rjPhase = 0; diverged = 0;
    tracker.reset();
    resetFilters();
    state.delayMs = null; state.erleDb = null; state.doubleTalk = false; state.converged = false; state.offsetMs = 0;
    state.restored = 'none';
    if (Number.isFinite(delayMs) && delayMs >= 0) seedDelay(delayMs);
  }

  /** Задержка известна заранее (прошлая проверка звука): опора сразу выровнена, оценщик стартует с неё. */
  function seedDelay(ms) {
    const Ds = Math.min(maxDref, (ms * sr) / 1000);
    Dref = Math.max(0, Math.round(Ds - marginS));
    tracker.state.delayMs = (Ds * 1000) / sr;
    state.delayMs = tracker.state.delayMs;
    state.offsetMs = (Dref * 1000) / sr;
    preTaps = Math.max(0, Math.floor(Ds - Dref - (PRE_GUARD_MS * sr) / 1000));
  }

  function initProp() {
    const decay = Math.exp(-2.4 / P);
    let s = 0;
    for (let p = 0; p < P; p++) { prop[p] = p ? prop[p - 1] * decay : 0.7; s += prop[p]; }
    for (let p = 0; p < P; p++) prop[p] = (0.99 * prop[p]) / s;
  }

  // разбиение p фильтра работает со спектром выровненного блока nb − p
  const slotOf = (p) => (nb - p >= 0 ? (nb - p) % SX : -1);

  /** Спектр выровненного блока m (опора, задержанная на dref отсчётов; окно 2B, конец — отсчёт m·B − dref) в кольцо R/I/E. */
  function spectrumInto(m, dref, R, I, E) {
    const end = m * B - dref;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const t = end - N + i;
      const v = t >= 0 && t >= nb * B - L ? xring[t % L] : 0;
      frame[i] = v;
      if (i >= B) e += v * v;
    }
    const slot = m % SX;
    fft.forward(frame, R, I, slot * K);
    E[slot] = e;
  }
  const spectrum = (m) => spectrumInto(m, Dref, XR, XI, XE);

  function filter(WR, WI) {
    YR.fill(0); YI.fill(0);
    for (let p = 0; p < P; p++) {
      const s = slotOf(p);
      if (s < 0) break;
      const xb = s * K, wb = p * K;
      for (let j = 0; j < K; j++) {
        const xr = XR[xb + j], xi = XI[xb + j], wr = WR[wb + j], wi = WI[wb + j];
        YR[j] += wr * xr - wi * xi;
        YI[j] += wr * xi + wi * xr;
      }
    }
    fft.inverse(YR, YI, tbuf);
  }

  /** Начать сдвиг опоры на newDref: основной фильтр сдвигается точно (через время), спектры пересчитываются — по частям,
   *  REALIGN_FFTS БПФ за блок. Пока идёт сдвиг, фильтры не учатся, выход — по старому выравниванию. */
  function startRealign(newDref) {
    if (newDref === Dref || rjPhase) return;
    rjDref = newDref; rjPhase = 1; rjIdx = 0;
    WsR.set(WfR); WsI.set(WfI);
  }

  /** Кусочек сдвига опоры (≤ REALIGN_FFTS БПФ). */
  function realignWork() {
    let budget = REALIGN_FFTS;
    if (rjPhase === 1) { // импульсная характеристика основного фильтра во времени
      while (budget-- > 0 && rjIdx < P) { fft.inverse(WsR, WsI, tbuf, rjIdx * K); hbuf.set(tbuf.subarray(0, B), rjIdx * B); rjIdx++; }
      if (rjIdx === P) {
        const delta = rjDref - Dref; // опора задержана сильнее — эхо раньше в фильтре
        if (Math.abs(delta) >= P * B) hbuf.fill(0);
        else if (delta > 0) { hbuf.copyWithin(0, delta); hbuf.fill(0, P * B - delta); }
        else { hbuf.copyWithin(-delta, 0, P * B + delta); hbuf.fill(0, 0, -delta); }
        rjPhase = 2; rjIdx = 0;
      }
      return;
    }
    if (rjPhase === 2) {
      while (budget-- > 0 && rjIdx < P) {
        tbuf.set(hbuf.subarray(rjIdx * B, rjIdx * B + B), 0); tbuf.fill(0, B);
        fft.forward(tbuf, WsR, WsI, rjIdx * K);
        rjIdx++;
      }
      if (rjIdx === P) { rjPhase = 3; rjLo = Math.max(0, nb - P + 1); rjHi = nb - 1; }
      return;
    }
    // фаза 3: спектры последних P блоков с новой задержкой — в теневое кольцо; новый блок — всегда
    spectrumInto(nb, rjDref, XR2, XI2, XE2); budget--;
    rjHi = nb;
    rjLo = Math.max(rjLo, nb - P + 1, 0);
    while (budget-- > 0 && rjLo < nb) { spectrumInto(rjLo, rjDref, XR2, XI2, XE2); rjLo++; }
    if (rjLo < nb) return;
    // готово: меняем кольца и фильтр. Если основной уже работал, фоновый получает гипотезу «отклик тот же, прыгнула
    // только задержка» (несдвинутый хороший снимок) — сравнение фильтров выберет лучшее.
    let t = XR; XR = XR2; XR2 = t; t = XI; XI = XI2; XI2 = t; t = XE; XE = XE2; XE2 = t;
    WfR.set(WsR); WfI.set(WsI);
    if (goodValid) { WbR.set(WgR); WbI.set(WgI); } else { WbR.set(WfR); WbI.set(WfI); }
    // задержка сдвинулась сильно (первый захват или прыжок): выученное раньше было не на тех отводах (тональный звук
    // «гасится» с любой задержкой) — гейт снова осторожен, пока фильтр не сойдётся заново; веса — как начальная точка
    if (Math.abs(rjDref - Dref) > forgetS) forgetConvergence();
    Dref = rjDref;
    Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
    rjPhase = 0;
  }

  function load(mic, ref, off = 0) {
    let sat = false, ex = 0;
    const w0 = (nb * B) % L;
    for (let i = 0; i < B; i++) {
      let m = mic[off + i], x = ref ? ref[off + i] : 0;
      if (!(m === m && Math.abs(m) < 1e3)) m = 0; // NaN/∞ из устройства не должны сломать фильтр
      if (!(x === x && Math.abs(x) < 1e3)) x = 0;
      if (m > 0.98 || m < -0.98) sat = true;
      dcMy = m - dcMx + R_DC * dcMy; dcMx = m; d[i] = dcMy;
      dcRy = x - dcRx + R_DC * dcRy; dcRx = x; xCur[i] = dcRy; xring[(w0 + i) % L] = dcRy;
      ex += dcRy * dcRy;
    }
    if (sat) saturated = 2;
    nb++;
    RE[nb % S] = ex;
    if (trackDelay) tracker.pushBlock(xCur, d, B);
  }

  // ---- стадия 0: спектр опоры, выходы обоих фильтров ----
  function stage0() {
    spectrum(nb);
    filter(WfR, WfI);
    for (let i = 0; i < B; i++) { yf[i] = tbuf[B + i]; ef[i] = d[i] - yf[i]; }
    filter(WbR, WbI);
    for (let i = 0; i < B; i++) { yb[i] = tbuf[B + i]; eb[i] = d[i] - yb[i]; }
  }

  // ---- стадия 1: выбор фильтра, выход, «двойной разговор», гейт, шаг адаптации ----
  function stage1() {
    Sff = 0; See = 0; Sdd = 0; Syf = 0; Syb = 0; Sey = 0;
    let Dbf = 0, Sfy = 0;
    for (let i = 0; i < B; i++) {
      Sff += ef[i] * ef[i]; See += eb[i] * eb[i]; Sdd += d[i] * d[i];
      Syf += yf[i] * yf[i]; Syb += yb[i] * yb[i]; Sey += eb[i] * yb[i]; Sfy += ef[i] * yf[i];
      const df = yf[i] - yb[i];
      Dbf += df * df;
    }
    Dbf += B * 1e-10;
    let spanMax = 0, anyMax = 0;
    spanE = 0;
    for (let p = 0; p < P; p++) { const s = slotOf(p); if (s >= 0) { spanE += prop[p] * XE[s]; if (XE[s] > spanMax) spanMax = XE[s]; } }
    for (let s = 0; s < S; s++) if (RE[s] > anyMax) anyMax = RE[s];
    refActive = spanMax > B * ACTIVE;
    refAny = anyMax > B * ACTIVE;
    const s0 = slotOf(0) < 0 ? 0 : slotOf(0);
    Sxx = XE[s0];
    for (let j = 0, xb = s0 * K; j < K; j++) xslow[j] = aX * xslow[j] + (1 - aX) * (XR[xb + j] * XR[xb + j] + XI[xb + j] * XI[xb + j]);

    if (!(Number.isFinite(Sff) && Number.isFinite(See) && Number.isFinite(Syb)) || Syb > 1e4 * (Sdd + B * 1e-6)) {
      resetFilters(); // численная расходимость: начинаем заново, гейт снова осторожен
      for (let i = 0; i < B; i++) { yf[i] = 0; ef[i] = d[i]; yb[i] = 0; eb[i] = d[i]; }
      Sff = See = Sdd; Syf = Syb = Sey = Sfy = 0;
    }

    // два фильтра: копировать фоновый в основной или откатить фоновый (Speex MDF) — только пока учимся
    let copied = false, resetBg = false;
    if (learning && !rjPhase) {
      const diff = Sff - See;
      Davg1 = 0.6 * Davg1 + 0.4 * diff;
      Davg2 = 0.85 * Davg2 + 0.15 * diff;
      Dvar1 = 0.36 * Dvar1 + 0.16 * Sff * Dbf;
      Dvar2 = 0.7225 * Dvar2 + 0.0225 * Sff * Dbf;
      if (diff * Math.abs(diff) > Sff * Dbf || Davg1 * Math.abs(Davg1) > 0.5 * Dvar1 || Davg2 * Math.abs(Davg2) > 0.25 * Dvar2) {
        WfR.set(WbR); WfI.set(WbI);
        Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
        copied = true;
      } else if (-diff * Math.abs(diff) > 4 * Sff * Dbf || -Davg1 * Math.abs(Davg1) > 4 * Dvar1 || -Davg2 * Math.abs(Davg2) > 4 * Dvar2) {
        WbR.set(WfR); WbI.set(WfI);
        for (let i = 0; i < B; i++) { yb[i] = yf[i]; eb[i] = ef[i]; }
        See = Sff; Syb = Syf; Sey = Sfy;
        Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
        resetBg = true;
      }
    }
    if (copied) {
      for (let i = 0; i < B; i++) { // плавный переход, чтобы не было щелчка
        const w = (i + 0.5) / B;
        out[i] = (1 - w) * ef[i] + w * eb[i];
        ygate[i] = (1 - w) * yf[i] + w * yb[i];
      }
      Sff = See; Syf = Syb; Sfy = Sey;
    } else for (let i = 0; i < B; i++) { out[i] = ef[i]; ygate[i] = yf[i]; }

    if (learning) noiseE = Sdd < noiseE ? 0.7 * noiseE + 0.3 * Sdd : noiseE * (1 + (0.35 * B) / sr); // пол шума микрофона
    const loud = Sdd > 8 * noiseE && Syf > 8 * noiseE; // эхо заметно выше шума — есть что сравнивать

    // расходимость сошедшегося фильтра: остаток громче микрофона на DIVERGE_DB несколько окон подряд (≈0,1 с) — фильтр
    // добавляет звук, которого в микрофоне нет (бывает и в шаге, где фильтр заморожен). Гейт ему верить не должен.
    let divNow = false;
    if (everConverged && refActive) { dvF += Sff; dvE += See; dvD += Sdd; dvN++; }
    if (dvN >= divWin) {
      divCnt = dvD > 8 * noiseE * dvN && dvF > divRatio * dvD ? divCnt + 1 : 0;
      divNow = divCnt >= DIVERGE_BLOCKS;
      if (!divNow) { dvF = dvE = dvD = 0; dvN = 0; }
    }
    if (divNow) {
      divCnt = 0; diverged++;
      const bgOk = learning && !rjPhase && dvE < 0.7 * dvD, bgBad = dvE >= dvD;
      dvF = dvE = dvD = 0; dvN = 0;
      if (bgOk) { WfR.set(WbR); WfI.set(WbI); } // фоновый в порядке — берём его
      else { // обнуляем основной (выход = микрофон, гейт осторожен, пока фильтр не сойдётся снова)
        WfR.fill(0); WfI.fill(0);
        if (bgBad || !learning) { WbR.fill(0); WbI.fill(0); unl.fill(1); gp.fill(0); gpAge = RES_GP_EVERY; }
        bNum.fill(0); bDen.fill(0);
        ready = false; sumAdapt = 0; // иначе «двойной разговор» по нулевому выходу заморозит и фоновый фильтр
        everConverged = false; erleNum = erleDen = 0; erleLin = 1; goodValid = false; cleanCnt = 0;
        if (probation > 0) { probation = 0; state.restored = 'discarded'; }
      }
      for (let i = 0; i < B; i++) { out[i] = d[i]; ygate[i] = 0; }
      Sff = Sdd; Syf = 0; Sfy = 0;
      brokenHold = blk(BROKEN_HOLD_S);
    }

    // «сломан»: остаток больше микрофона или почти целиком повторяет оценку эха (громкость/путь изменились). И когда
    // фильтр заморожен: шаг слушает, громкость прибавили — гейт должен стать осторожным, а не верить старой ERLE
    // (гитара ребёнка с оценкой эха не коррелирует и микрофона не громче — её это не задевает)
    const corr = Syf > 0 && Sff > 0 ? (Sfy * Sfy) / (Sff * Syf) : 0;
    const broken = refActive && loud && Syf > 0.05 * Sdd && (Sff > BROKEN_RATIO * Sdd || (ready && corr > CORR_BROKEN && Sff > (DT_RATIO * Syf) / erleLin));
    brokenCnt = broken ? brokenCnt + 1 : 0;
    // замороженный фильтр: «сломан» — только устойчиво (громкость, путь); короткое несовпадение на новом звуке — нет
    if (brokenCnt >= (learning ? 2 : blk(BROKEN_FROZEN_S))) brokenHold = blk(BROKEN_HOLD_S);
    else if (brokenHold > 0) brokenHold--;

    // новый звук опоры (у прямого звука): фильтр его ещё не знает, остаток вырастет — это не игра ребёнка
    const xNew = Math.max(Sxx, XE[slotOf(1) < 0 ? 0 : slotOf(1)]);
    if (xNew > NOVELTY_RATIO * refSlow + B * ACTIVE) novelty = blk(NOVELTY_HOLD_MS / 1000);
    else if (novelty > 0) novelty--;
    refSlow = xNew > refSlow ? 0.5 * refSlow + 0.5 * xNew : 0.9 * refSlow + 0.1 * xNew;
    // «двойной разговор»: остаток намного больше обычного для этого фильтра (по последней ERLE чистых блоков).
    // Проверка включается, как только фильтр заработал, и больше не выключается (до сброса).
    // (на испытании восстановленного фильтра «двойного разговора» нет: в чужой комнате остаток велик — это не ребёнок)
    const dtInst = ready && probation === 0 && refActive && !broken && (novelty === 0 || !NOVELTY_EXEMPT) && Sff > DT_RATIO * (Syf / erleLin) + 4 * noiseE;
    if (dtInst) dtHang = 3; else if (dtHang > 0) dtHang--;
    const dt = dtHang > 0;
    state.doubleTalk = dt;

    // оценки ERLE — только по чистым блокам: учимся, звучит опора (не «новый звук»), ребёнка не слышно, нет перегрузки.
    // Забывание медленной ERLE — по времени (пока учимся), а не по чистым блокам: на щелчках и колокольчиках чистых
    // блоков мало, и ранние блоки несошедшегося фильтра иначе держат ERLE низкой секундами.
    if (learning && !rjPhase) { erleNum *= lam; erleDen *= lam; }
    const clean = learning && !rjPhase && refActive && !dt && novelty === 0 && saturated === 0 && Sdd > 8 * noiseE;
    cleanBlk = clean && brokenHold === 0;
    if (clean) {
      fNum = lamF * fNum + Sdd;
      fDen = lamF * fDen + Sff;
      erleFast = 10 * Math.log10((fNum + 1e-20) / (fDen + 1e-20));
      if (!ready && erleFast >= READY_DB && sumAdapt > P / 2) ready = true;
      // снимок хорошо работающего фильтра: при смене задержки он — гипотеза «комната та же»
      if (ready && erleFast >= CONVERGED_DB + 5 && brokenHold === 0 && !broken && nb % blk(0.25) === 0) { WgR.set(WfR); WgI.set(WfI); goodValid = true; }
      if (brokenHold === 0) {
        erleNum += Sdd;
        erleDen += Sff;
        state.erleDb = 10 * Math.log10((erleNum + 1e-20) / (erleDen + 1e-20));
        erleLin = Math.min(1000, Math.max(1, (erleNum + 1e-20) / (erleDen + 1e-20)));
        if (ready && state.erleDb >= CONVERGED_DB && cleanCnt >= blk(CONVERGED_MIN_S)) everConverged = true;
      }
    }
    // восстановленный фильтр на испытании: первая секунда звука приложения (пока учимся), не только «чистые» блоки
    if (probation > 0 && learning && !rjPhase && refActive && saturated === 0 && Sdd > 8 * noiseE) {
      probNum += Sdd; probDen += Sff;
      if (--probation === 0) {
        if (probNum < Math.pow(10, PROBATION_DB / 10) * probDen) { resetFilters(); state.restored = 'discarded'; }
        else state.restored = 'kept';
      }
    }

    // выход для гейта: оценка остаточного эха
    if (!everConverged || brokenHold > 0 || probation > 0) { // восстановленный фильтр на испытании — тоже осторожно
      const a = refAny ? 1 : 0;
      for (let i = 0; i < B; i++) echo[i] = out[i] * (actPrev + ((a - actPrev) * (i + 1)) / B);
      actPrev = a;
      gPrev = 0;
    } else {
      const g = Math.sqrt(Math.max(1 / erleLin, GATE_FLOOR) * (novelty > 0 ? NOVELTY_BOOST : 1)) * GATE_SAFETY;
      const g0 = gPrev || g;
      for (let i = 0; i < B; i++) echo[i] = ygate[i] * (g0 + ((g - g0) * (i + 1)) / B);
      gPrev = g;
      actPrev = 1;
    }
    state.converged = everConverged && brokenHold === 0 && probation === 0;
    state.learning = learning;
    debug.Sdd = Sdd; debug.Sff = Sff; debug.Syf = Syf; debug.See = See; debug.copied = copied; debug.resetBg = resetBg;
    debug.broken = broken; debug.novelty = novelty; debug.erleLin = erleLin; debug.dt = dt; debug.ready = ready; debug.erleFast = erleFast;
    debug.mode = brokenHold > 0 || !everConverged || probation > 0 ? 1 : 0; debug.diverged = diverged; debug.realigning = rjPhase > 0;

    // шаг адаптации: заморозка, пока шаг слушает, при тишине опоры, перегрузке, «двойном разговоре» и сдвиге опоры
    frozen = !learning || rjPhase > 0 || !refActive || saturated > 0 || (dt && brokenHold === 0);
    debug.frozen = frozen;
    if (frozen) return;
    cleanCnt++; // блоков обучения с начала (для CONVERGED_MIN_S)
    // спектр ошибки фонового фильтра — для градиента
    for (let i = 0; i < B; i++) { tbuf[i] = 0; tbuf[B + i] = eb[i]; }
    fft.forward(tbuf, ER, EI);
    power.fill(0); // знаменатель: энергия опоры во всех разбиениях с весами prop
    for (let p = 0; p < P; p++) {
      const s = slotOf(p);
      if (s < 0) break;
      const xb = s * K, g = prop[p];
      for (let j = 0; j < K; j++) power[j] += g * (XR[xb + j] * XR[xb + j] + XI[xb + j] * XI[xb + j]);
    }
    let m = 0, xMax = 0;
    for (let j = 0; j < K; j++) { m += power[j]; if (xslow[j] > xMax) xMax = xslow[j]; }
    const reg = Math.max((NORM_REG * m) / K, regFloor) + eps;
    const xMin = exciteRatio * xMax;
    // если остаток намного громче опоры (вероятно, не эхо) — шаг меньше
    const rate = STEP * Math.min(1, (4 * spanE) / Math.max(See, B * 1e-10));
    for (let j = 0; j < K; j++) mu[j] = xslow[j] >= xMin ? rate / (power[j] + reg) : 0; // «пустые» бины не учатся
    if (ready && novelty > 0) {
      // новый звук опоры: «двойной разговор» не ищем (остаток вырос из-за незнакомых частот), но бины, где остаток
      // намного больше возможного эха (мало опоры — это игра ребёнка), учатся слабее. YR/YI — спектр выхода фонового
      // фильтра (стадия 0); возможное эхо в бине — больше из выученного и «средней» по спектру передачи комнаты.
      let sy = 0;
      for (let j = 0; j < K; j++) sy += YR[j] * YR[j] + YI[j] * YI[j];
      const gbb = (0.25 * sy) / (m + 1e-30);
      for (let j = 0; j < K; j++) {
        const yk = YR[j] * YR[j] + YI[j] * YI[j], ek = ER[j] * ER[j] + EI[j] * EI[j];
        const bound = NOVELTY_GUARD * Math.max(0.5 * yk, gbb * power[j]);
        if (ek > bound) mu[j] *= bound / ek;
      }
    }
    if (post) for (let j = 0; j < K; j++) if (mu[j] > 0) unl[j] *= 1 - RES_LEARN * Math.min(1, (mu[j] * power[j]) / STEP);
    sumAdapt += rate;
  }

  // ---- стадия 2: градиент фонового фильтра, пропорциональные шаги, кусочек оценки задержки ----
  function stage2() {
    if (!frozen) {
      for (let p = 0; p < P; p++) {
        const s = slotOf(p);
        if (s < 0) break;
        const xb = s * K, wb = p * K, g = prop[p];
        for (let j = 0; j < K; j++) {
          const m = mu[j] * g;
          if (m === 0) continue;
          const xr = XR[xb + j], xi = XI[xb + j], er = ER[j], ei = EI[j];
          WbR[wb + j] += m * (xr * er + xi * ei);
          WbI[wb + j] += m * (xr * ei - xi * er);
        }
      }
      {
        let maxN = 0, sum = 0;
        for (let p = 0; p < P; p++) {
          let s = 0;
          const wb = p * K;
          for (let j = 0; j < K; j++) s += WbR[wb + j] * WbR[wb + j] + WbI[wb + j] * WbI[wb + j];
          prop[p] = Math.sqrt(s) + 1e-12;
          if (prop[p] > maxN) maxN = prop[p];
        }
        if (maxN > 1e-9) { // пропорциональные шаги (IPNLMS): быстрее там, где отклик уже есть
          for (let p = 0; p < P; p++) { prop[p] += PROP_FLOOR * maxN; sum += prop[p]; }
          for (let p = 0; p < P; p++) prop[p] = (0.99 * prop[p]) / sum;
        } else initProp();
      }
    }
    if (saturated > 0) saturated--;
    if (trackDelay) tracker.work();
  }

  let preTaps = 0; // столько первых отводов (от начала опоры) не может содержать эхо
  function constrain(WR, WI, p) {
    const off = p * K;
    const z = Math.min(B, Math.max(0, preTaps - p * B)); // отводы этого разбиения раньше прямого звука
    if (z >= B) { WR.fill(0, off, off + K); WI.fill(0, off, off + K); return; }
    fft.inverse(WR, WI, tbuf, off);
    for (let i = 0; i < z; i++) tbuf[i] = 0;
    for (let i = B; i < N; i++) tbuf[i] = 0;
    fft.forward(tbuf, WR, WI, off);
  }

  // ---- стадия 3: ограничение градиента (по очереди), сдвиг опоры (по частям), состояние ----
  function stage3() {
    if (!frozen) {
      constrain(WbR, WbI, 0);
      for (let c = 0; c < CONSTRAIN_PER_BLOCK && P > 1; c++) { constrain(WbR, WbI, rr); rr = rr + 1 >= P ? 1 : rr + 1; }
    }
    if (rjPhase) realignWork();
    else if (trackDelay && learning) { // пока шаг слушает, задержку не трогаем: комната та же, а гитара мешает оценке
      const ts = tracker.state;
      if (ts.delayMs !== null) {
        const Ds = Math.min(maxDref + marginS, (ts.delayMs * sr) / 1000);
        if (Math.abs(Ds - Dref - marginS) > tolS) startRealign(Math.max(0, Math.min(maxDref, Math.round(Ds - marginS))));
        else preTaps = Math.max(0, Math.floor(Ds - Dref - (PRE_GUARD_MS * sr) / 1000));
        state.delayMs = ts.delayMs;
        state.confidence = ts.confidence;
      }
    }
    state.offsetMs = (Dref * 1000) / sr;
    if (post) postFilter();
  }

  /** Передача комнаты по разбиениям: средняя |W|² основного фильтра по выученным бинам. */
  function updateGp() {
    let wsum = 0;
    for (let j = 0; j < K; j++) wsum += 1 - unl[j];
    for (let p = 0; p < P; p++) {
      if (wsum < 1) { gp[p] = 0; continue; }
      let s = 0;
      const wb = p * K;
      for (let j = 0; j < K; j++) s += (1 - unl[j]) * (WfR[wb + j] * WfR[wb + j] + WfI[wb + j] * WfI[wb + j]);
      gp[p] = s / wsum;
    }
  }

  // ---- постфильтр для анализа: граница остаточного эха в каждом бине и маска ----
  // R_k = |Ŷ_k|²·(1/ERLE)·запас + доля невыученного_k · Σ_p передача_p·|X_p,k|² · запас. Остаток проходит в бине настолько,
  // насколько он громче R_k (ребёнок в своих бинах проходит, эхо — нет); второй выход — оценка эха, прошедшего маску,
  // плюс RES_KAPPA всей оценки. Кадры 2B с sqrt-Hann и перекрытием 50 %: выход на блок позже.
  function postFilter() {
    for (let i = 0; i < B; i++) { fA[i] = eHist[i] * win[i]; fA[B + i] = out[i] * win[B + i]; }
    fft.forward(fA, AR, AI);
    for (let i = 0; i < B; i++) { fA[i] = yHist[i] * win[i]; fA[B + i] = ygate[i] * win[B + i]; }
    fft.forward(fA, BR, BI);
    eHist.set(out); yHist.set(ygate);
    // ERLE по бинам: спектр микрофона того же кадра; забывание по времени, пока учимся; копим только чистые блоки
    for (let i = 0; i < B; i++) { fA[i] = dHist[i] * win[i]; fA[B + i] = d[i] * win[B + i]; }
    fft.forward(fA, CR, CI);
    dHist.set(d);
    if (learning && !rjPhase) for (let j = 0; j < K; j++) { bNum[j] *= aB; bDen[j] *= aB; }
    if (cleanBlk) {
      const nf = 8 * noiseE; // мощность шума в бине кадра ≈ noiseE (окно sqrt-Hann, Σw² = B): копим, где эхо над шумом
      for (let j = 0; j < K; j++) {
        const c2 = CR[j] * CR[j] + CI[j] * CI[j];
        if (c2 > nf) { bNum[j] += c2; bDen[j] += AR[j] * AR[j] + AI[j] * AI[j]; }
      }
    }
    const careful = !everConverged || brokenHold > 0 || probation > 0;
    if (!careful && ++gpAge >= RES_GP_EVERY) { gpAge = 0; updateGp(); }
    // новый тон опоры в бине (пик спектра, которого в бине недавно не было): у щелчка пиков нет — он не «новый тон»
    const s0 = slotOf(0) < 0 ? 0 : slotOf(0), xb0 = s0 * K, hold = blk(RES_TONE_HOLD_S);
    for (let j = 0; j < K; j++) {
      const x = XR[xb0 + j] * XR[xb0 + j] + XI[xb0 + j] * XI[xb0 + j];
      if (j >= 2 && j < K - 2 && x > RES_TONE_RATIO * toneMax[j] + eps) {
        const l = XR[xb0 + j - 2] * XR[xb0 + j - 2] + XI[xb0 + j - 2] * XI[xb0 + j - 2];
        const r = XR[xb0 + j + 2] * XR[xb0 + j + 2] + XI[xb0 + j + 2] * XI[xb0 + j + 2];
        if (x > RES_TONE_RATIO * Math.max(l, r)) toneHold[j] = hold;
      }
      toneMax[j] = Math.max(aT * toneMax[j], x);
    }
    if (!careful) for (let j = 0; j < K; j++) { // прогноз полного эха по бинам (только там, где он нужен)
      if (!(unl[j] > 1e-3 || toneHold[j] > 0)) continue;
      let sx = 0;
      for (let p = 0; p < P; p++) {
        const sl = slotOf(p);
        if (sl < 0) break;
        const xb = sl * K + j;
        sx += gp[p] * (XR[xb] * XR[xb] + XI[xb] * XI[xb]);
      }
      sxK[j] = sx;
    }
    const act = refAny ? 1 : 0;
    const eL = careful ? 0 : Math.max(1 / erleLin, GATE_FLOOR) * GATE_SAFETY * GATE_SAFETY;
    for (let j = 0; j < K; j++) {
      const er = AR[j], ei = AI[j], ek = er * er + ei * ei;
      let a, c; // амплитуда маски остатка; оценка эха после маски (относительно |E|)
      if (careful) { a = 1; c = act; } // фильтр ещё не сошёлся или «сломан»: эхо = сам остаток, пока звучит опора
      else {
        // бин, который на деле гасит хуже средней ERLE (речь с новой высотой), получает свою, большую границу
        const ej = bNum[j] > 1e-12 ? Math.min(1, bDen[j] / bNum[j]) * GATE_SAFETY * GATE_SAFETY : 0;
        let rk = Math.max(eL, ej) * (BR[j] * BR[j] + BI[j] * BI[j]);
        const th = toneHold[j] > 0 ? (toneHold[j]--, RES_TONE_FRAC) : 0;
        if (unl[j] > 1e-3 || th > 0) rk += 0.5 * Math.max(RES_U_SAFE * unl[j], th) * sxK[j];
        const g = ek > 0 ? Math.max(0, 1 - (RES_BETA * rk) / ek) : 0;
        a = Math.sqrt(g);
        c = ek > 1e-30 ? Math.sqrt(((g + RES_KAPPA) * rk) / ek) : 0;
        if (ek <= 1e-30) { AR[j] = 0; AI[j] = 0; BR[j] = Math.sqrt(RES_KAPPA * rk); BI[j] = 0; continue; }
      }
      BR[j] = er * c; BI[j] = ei * c;
      AR[j] = er * a; AI[j] = ei * a;
    }
    fft.inverse(AR, AI, fA);
    for (let i = 0; i < B; i++) { pfOut[i] = olaO[i] + fA[i] * win[i]; olaO[i] = fA[B + i] * win[B + i]; }
    fft.inverse(BR, BI, fA);
    for (let i = 0; i < B; i++) { pfEcho[i] = olaE[i] + fA[i] * win[i]; olaE[i] = fA[B + i] * win[B + i]; }
  }

  function step(s) {
    if (!enabled) return;
    if (s === 0) stage0();
    else if (s === 1) stage1();
    else if (s === 2) stage2();
    else stage3();
  }

  // с post выходы — постфильтр (на блок позже); без него — линейный остаток и оценка эха по всей полосе
  function read(outBlk, echoBlk) {
    if (!enabled) return;
    const o = post ? pfOut : out, e = post ? pfEcho : echo;
    for (let i = 0; i < B; i++) { outBlk[i] = o[i]; echoBlk[i] = e[i]; }
  }

  function processBlock(mic, ref, outBlk, echoBlk, off = 0) {
    load(mic, ref, off);
    for (let s = 0; s < AEC_STAGES; s++) step(s);
    const o = post ? pfOut : out, e = post ? pfEcho : echo;
    for (let i = 0; i < B; i++) { outBlk[off + i] = o[i]; echoBlk[off + i] = e[i]; }
  }

  /** Обработка целых сигналов (длина кратна блоку). Выход без задержки: out[i] соответствует mic[i]. */
  function process(mic, ref) {
    if (mic.length % B !== 0 || ref.length !== mic.length) throw new RangeError(`Длина должна быть кратна ${B} и одинакова у входов`);
    const o = new Float32Array(mic.length), e = new Float32Array(mic.length);
    for (let off = 0; off < mic.length; off += B) processBlock(mic, ref, o, e, off);
    return { out: o, echo: e };
  }

  /** Шаг слушает ребёнка (false) или нет (true). */
  function setLearning(on) {
    learning = Boolean(on);
    state.learning = learning;
    if (learning) { Davg1 = Davg2 = Dvar1 = Dvar2 = 0; dtHang = 0; }
  }

  /** Снимок для хранения между запусками; null — нечего сохранять (фильтр не сошёлся). internal — перенос внутри
   *  ворклета (пересоздание фильтра): можно и на испытании. */
  function exportState({ internal = false } = {}) {
    if (!everConverged || (probation > 0 && !internal) || rjPhase) return null;
    const W = new Float32Array(2 * P * K);
    for (let i = 0; i < P * K; i++) { W[i] = WfR[i]; W[P * K + i] = WfI[i]; }
    return { v: 1, sampleRate: sr, blockSize: B, partitions: P, dref: Dref, delayMs: state.delayMs, erleDb: state.erleDb, W, U: Float32Array.from(unl) };
  }

  /** Восстановить снимок. false — не подходит (другая частота/блок/длина или мусор). Восстановленный фильтр работает сразу,
   *  но первую секунду чистого звука приложения он «на испытании»: ERLE < PROBATION_DB → сброс. */
  function importState(st) {
    if (!st || st.v !== 1 || st.sampleRate !== sr || st.blockSize !== B || st.partitions !== P) return false;
    const W = st.W;
    if (!W || W.length !== 2 * P * K || !Number.isFinite(st.dref) || st.dref < 0 || st.dref > maxDref) return false;
    for (let i = 0; i < W.length; i++) if (!Number.isFinite(W[i]) || Math.abs(W[i]) > 1e6) return false;
    resetFilters();
    for (let i = 0; i < P * K; i++) { WfR[i] = WbR[i] = WgR[i] = W[i]; WfI[i] = WbI[i] = WgI[i] = W[P * K + i]; }
    const U = st.U;
    if (U && U.length === K) for (let j = 0; j < K; j++) unl[j] = Number.isFinite(U[j]) ? Math.min(1, Math.max(0, U[j])) : 1;
    else unl.fill(0.5);
    updateGp();
    rjPhase = 0;
    Dref = Math.round(st.dref);
    if (Number.isFinite(st.delayMs)) { tracker.state.delayMs = st.delayMs; state.delayMs = st.delayMs; }
    preTaps = state.delayMs != null ? Math.max(0, Math.floor((state.delayMs * sr) / 1000 - Dref - (PRE_GUARD_MS * sr) / 1000)) : 0;
    for (let p = 0; p < P; p++) if (nb - p >= 0) spectrum(nb - p);
    const e = Number.isFinite(st.erleDb) ? Math.pow(10, st.erleDb / 10) : 10;
    erleLin = Math.min(1000, Math.max(1, e / 2)); // на 3 дБ осторожнее сохранённой
    state.erleDb = 10 * Math.log10(erleLin);
    erleNum = erleLin; erleDen = 1;
    ready = true; everConverged = true; goodValid = true; sumAdapt = P;
    probation = blk(PROBATION_S); probNum = 0; probDen = 0;
    state.restored = 'probation';
    state.offsetMs = (Dref * 1000) / sr;
    return true;
  }

  reset();
  return {
    blockSize: B,
    partitions: P,
    stages: AEC_STAGES,
    /** Выход на столько блоков позже входа (постфильтр добавляет один). */
    latencyBlocks: post ? 1 : 0,
    state,
    debug,
    load,
    step,
    read,
    process,
    processBlock,
    reset,
    setLearning,
    exportState,
    importState,
    get enabled() { return enabled; },
    set enabled(v) { enabled = Boolean(v); },
  };
}

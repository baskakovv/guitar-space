// Своё эхоподавление (AEC) для «Аккордия». Чистое ядро без Web Audio: его импортирует AudioWorklet и тесты.
//
// Схема (по мотивам Speex MDF, с упрощениями под наш случай):
// • Опора (всё, что приложение выводит через мастер-шину) задерживается на целое число блоков ≈ найденная задержка − запас.
//   Задержку ищет GCC-PHAT (delay-est.js). Сдвиг кратен блоку, поэтому при смене задержки веса фильтра сдвигаются точно.
// • Блочный частотный NLMS с разбиением (PBFDAF/MDF, overlap-save, блок B, БПФ 2B, P разбиений ≈ 160 мс хвоста).
//   Шаг нормирован по сглаженной мощности опоры в каждом бине и меняется по оценке «утечки» (доля остаточного эха).
// • Два фильтра: фоновый учится всегда (кроме «двойного разговора»), основной даёт выход и только копируется из фонового,
//   если тот стабильно лучше. Если фоновый стал хуже (учился на гитаре) — его откатывают к основному.
// • «Двойной разговор» (ребёнок играет поверх эха): остаток заметно больше ожидаемого остаточного эха → адаптация замирает.
// • Выход echo — оценка ОСТАТОЧНОГО эха для гейта в mic.js. Пока фильтр не сошёлся или «сломан» (задержка прыгнула,
//   громкость изменилась), echo = сам остаток, пока звучит опора: гейт тогда ничего не пропускает.
//
// Работа одного блока разбита на 4 стадии (step(0..3)), чтобы ворклет делал по одной стадии за квант 128 отсчётов.
// После создания память не выделяется.
import { createRealFFT } from './fft.js';
import { createDelayTracker } from './delay-est.js';

export const AEC_STAGES = 4;
/** Блок по умолчанию: 256 отсчётов (5,3 мс при 48 кГц) — вдвое чаще обновления, чем 512, и вдвое меньше задержка. */
export const AEC_BLOCK = 256;
/** Параметры по умолчанию (createAec({tune}) меняет их для опытов и dev/aec.html). */
export const AEC_DEFAULTS = Object.freeze({
  MARGIN_MS: 6, // опора задерживается на (задержка − запас): фильтр видит и чуть-чуть «до» прямого звука
  REALIGN_TOL_MS: 2, // задержка ушла дальше этого от «запаса» — сдвигаем опору (с точностью до отсчёта)
  ACTIVE: 1e-6, // энергия опоры на отсчёт: −60 dBFS — ниже опора «молчит»
  STEP: 0.7, // шаг NLMS (доля ошибки, убираемая за блок)
  NORM_REG: 0.01, // регуляризация нормировки: доля средней по бинам энергии опоры (тихие бины не раскачивают фильтр)
  PROP_FLOOR: 0.1, // доля максимального веса, которую получает каждое разбиение (IPNLMS)
  CONSTRAIN_PER_BLOCK: 1, // сколько разбиений, кроме нулевого, ограничивать за блок (по очереди, AUMDF)
  PRE_GUARD_MS: 2, // эхо не приходит раньше измеренной задержки: отводы раньше (задержка − 2 мс) обнуляются
  DT_RATIO: 8, // остаток в 8 раз (9 дБ) больше обычного для этого фильтра → ребёнок играет, фильтр не учится
  BROKEN_RATIO: 1.12, // остаток больше микрофона: фильтр «добавляет» эхо, которого нет
  CORR_BROKEN: 0.5, // остаток почти целиком повторяет оценку эха: изменилась громкость или путь
  GATE_SAFETY: 1.41, // +3 дБ к оценке остаточного эха для гейта
  GATE_FLOOR: 1e-3, // гейт не верит в подавление лучше −30 дБ
  CONVERGED_DB: 10, // ERLE, после которой гейт переходит с осторожного режима на оценку остаточного эха
  LEARN_ON_DB: 4, // быстрая ERLE ниже — фильтр «не работает», «двойной разговор» не ищем
  LEARN_OFF_DB: 8, // быстрая ERLE выше — фильтр работает
  BROKEN_HOLD_S: 0.3,
  LONG_DT_S: 1.5, // «двойной разговор» дольше — учимся медленно (иначе не догоним изменения комнаты)
  NOVELTY_RATIO: 4, // энергия опоры у прямого звука выросла в 4 раза (6 дБ) против недавней — пришёл новый звук
  NOVELTY_HOLD_MS: 150, // столько после нового звука опоры фильтр ещё учится, а гейт осторожнее
  NOVELTY_BOOST: 4, // во столько раз (по энергии) гейт поднимает оценку остаточного эха на новом звуке
  NOVELTY_EXEMPT: true, // на новом звуке опоры не искать «двойной разговор»
  NOVELTY_GUARD: 4, // на новом звуке бин учится в полную силу, только если остаток в нём не больше 4× возможного эха
});

export function createAec({ sampleRate = 48000, blockSize = AEC_BLOCK, partitions, maxDelayMs = 400, tailMs = 150, tune = {} } = {}) {
  const T = { ...AEC_DEFAULTS, ...tune };
  const { MARGIN_MS, REALIGN_TOL_MS, ACTIVE, STEP, NORM_REG, PROP_FLOOR, CONSTRAIN_PER_BLOCK, PRE_GUARD_MS, DT_RATIO, BROKEN_RATIO, CORR_BROKEN, GATE_SAFETY, GATE_FLOOR, CONVERGED_DB, LEARN_ON_DB, LEARN_OFF_DB, BROKEN_HOLD_S, LONG_DT_S, NOVELTY_RATIO, NOVELTY_HOLD_MS, NOVELTY_BOOST, NOVELTY_GUARD, NOVELTY_EXEMPT } = T;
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

  const XR = new Float64Array(SX * K), XI = new Float64Array(SX * K), XE = new Float64Array(SX), RE = new Float64Array(S);
  const xring = new Float64Array(L), hbuf = new Float64Array(P * B);
  const WfR = new Float64Array(P * K), WfI = new Float64Array(P * K);
  const WbR = new Float64Array(P * K), WbI = new Float64Array(P * K);
  const WgR = new Float64Array(P * K), WgI = new Float64Array(P * K); // последний «хороший» отклик (для смены задержки)
  const xCur = new Float64Array(B);
  const d = new Float64Array(B);
  const frame = new Float64Array(N), tbuf = new Float64Array(N);
  const YR = new Float64Array(K), YI = new Float64Array(K);
  const yf = new Float64Array(B), yb = new Float64Array(B), ef = new Float64Array(B), eb = new Float64Array(B);
  const out = new Float64Array(B), echo = new Float64Array(B), ygate = new Float64Array(B);
  const ER = new Float64Array(K), EI = new Float64Array(K), power = new Float64Array(K), mu = new Float64Array(K);
  const prop = new Float64Array(P);

  const R_DC = 1 - (2 * Math.PI * 20) / sr;
  const lam = Math.exp(-B / (0.5 * sr)); // ERLE: постоянная времени 0,5 с
  const lamF = Math.exp(-B / (0.15 * sr)); // быстрая ERLE для режима обучения
  const eps = N * 1e-10;

  let dcMx, dcMy, dcRx, dcRy, Dref, nb, saturated, rr;
  let Davg1, Davg2, Dvar1, Dvar2, sumAdapt, adapted, erleNum, erleDen, fNum, fDen, erleFast;
  let everConverged, brokenCnt, brokenHold, dtHang, dtRun, gPrev, actPrev, enabled = true;
  let refSlow, novelty, erleLin, goodValid;
  let Sff, See, Sdd, Syf, Syb, Sey, Sxx, refActive, refAny, frozen, noiseE, spanE = 0;

  const state = { delayMs: null, erleDb: null, doubleTalk: false, converged: false, offsetMs: 0, confidence: 0 };
  // подробности последнего блока (для dev/aec.html и отладки); только числа, без выделений памяти
  const debug = { Sdd: 0, Sff: 0, Syf: 0, See: 0, copied: false, resetBg: false, broken: false, dt: false, adapted: false, erleFast: 0, frozen: false, mode: 0 };

  function resetFilters() {
    WfR.fill(0); WfI.fill(0); WbR.fill(0); WbI.fill(0);
    Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
    sumAdapt = 0; adapted = false;
    erleNum = 0; erleDen = 0; everConverged = false; fNum = 0; fDen = 0; erleFast = 0;
    brokenCnt = 0; brokenHold = 0; dtHang = 0; dtRun = 0;
    gPrev = 0; actPrev = 0; refSlow = 0; novelty = 0; erleLin = 1; goodValid = false;
    WgR.fill(0); WgI.fill(0);
    initProp();
  }

  function reset() {
    XR.fill(0); XI.fill(0); XE.fill(0); RE.fill(0); xring.fill(0); xCur.fill(0); power.fill(0);
    dcMx = dcMy = dcRx = dcRy = 0;
    Dref = 0; nb = 0; saturated = 0; rr = 1; noiseE = B * 1e-7;
    tracker.reset();
    resetFilters();
    state.delayMs = null; state.erleDb = null; state.doubleTalk = false; state.converged = false; state.offsetMs = 0;
  }

  function initProp() {
    const decay = Math.exp(-2.4 / P);
    let s = 0;
    for (let p = 0; p < P; p++) { prop[p] = p ? prop[p - 1] * decay : 0.7; s += prop[p]; }
    for (let p = 0; p < P; p++) prop[p] = (0.99 * prop[p]) / s;
  }

  // разбиение p фильтра работает со спектром выровненного блока nb − p
  const slotOf = (p) => (nb - p >= 0 ? (nb - p) % SX : -1);

  /** Спектр выровненного блока m: опора, задержанная на Dref отсчётов, окно 2B, конец которого — отсчёт m·B − Dref. */
  function spectrum(m) {
    const end = m * B - Dref;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const t = end - N + i;
      const v = t >= 0 && t >= nb * B - L ? xring[t % L] : 0;
      frame[i] = v;
      if (i >= B) e += v * v;
    }
    const slot = m % SX;
    fft.forward(frame, XR, XI, slot * K);
    XE[slot] = e;
  }

  /** Сдвиг импульсной характеристики на −delta отсчётов (опора задержана сильнее — эхо раньше в фильтре). Точный:
   *  через время, 2P БПФ; бывает только при смене задержки. */
  function shiftTaps(WR, WI, delta) {
    if (Math.abs(delta) >= P * B) { WR.fill(0); WI.fill(0); return; }
    for (let p = 0; p < P; p++) { fft.inverse(WR, WI, tbuf, p * K); hbuf.set(tbuf.subarray(0, B), p * B); }
    if (delta > 0) { hbuf.copyWithin(0, delta); hbuf.fill(0, P * B - delta); }
    else { hbuf.copyWithin(-delta, 0, P * B + delta); hbuf.fill(0, 0, -delta); }
    for (let p = 0; p < P; p++) { tbuf.set(hbuf.subarray(p * B, p * B + B), 0); tbuf.fill(0, B); fft.forward(tbuf, WR, WI, p * K); }
  }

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

  /** Новая задержка опоры. Основной фильтр сдвигается точно (его выход не меняется). Если он уже работал, фоновый
   *  получает гипотезу «отклик тот же, прыгнула только задержка» (несдвинутый основной) — сравнение фильтров выберет
   *  лучшее. Спектры последних P блоков пересчитываются с новой задержкой. */
  function realign(newDref) {
    const delta = newDref - Dref;
    if (!delta) return;
    const hypothesis = goodValid;
    if (hypothesis) { WbR.set(WgR); WbI.set(WgI); }
    shiftTaps(WfR, WfI, delta);
    if (!hypothesis) { WbR.set(WfR); WbI.set(WfI); }
    Dref = newDref;
    for (let p = 0; p < P; p++) if (nb - p >= 0) spectrum(nb - p);
    Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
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
    tracker.pushBlock(xCur, d, B);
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
    Sxx = XE[slotOf(0) < 0 ? 0 : slotOf(0)];

    if (!(Number.isFinite(Sff) && Number.isFinite(See) && Number.isFinite(Syb)) || Syb > 1e4 * (Sdd + B * 1e-6)) {
      resetFilters(); // расходимость: начинаем заново, гейт снова осторожен
      for (let i = 0; i < B; i++) { yf[i] = 0; ef[i] = d[i]; yb[i] = 0; eb[i] = d[i]; }
      Sff = See = Sdd; Syf = Syb = Sey = Sfy = 0;
    }

    // два фильтра: копировать фоновый в основной или откатить фоновый (Speex MDF)
    const diff = Sff - See;
    Davg1 = 0.6 * Davg1 + 0.4 * diff;
    Davg2 = 0.85 * Davg2 + 0.15 * diff;
    Dvar1 = 0.36 * Dvar1 + 0.16 * Sff * Dbf;
    Dvar2 = 0.7225 * Dvar2 + 0.0225 * Sff * Dbf;
    let copied = false, resetBg = false;
    if (diff * Math.abs(diff) > Sff * Dbf || Davg1 * Math.abs(Davg1) > 0.5 * Dvar1 || Davg2 * Math.abs(Davg2) > 0.25 * Dvar2) {
      WfR.set(WbR); WfI.set(WbI);
      Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
      copied = true;
      for (let i = 0; i < B; i++) { // плавный переход, чтобы не было щелчка
        const w = (i + 0.5) / B;
        out[i] = (1 - w) * ef[i] + w * eb[i];
        ygate[i] = (1 - w) * yf[i] + w * yb[i];
      }
    } else {
      if (-diff * Math.abs(diff) > 4 * Sff * Dbf || -Davg1 * Math.abs(Davg1) > 4 * Dvar1 || -Davg2 * Math.abs(Davg2) > 4 * Dvar2) {
        WbR.set(WfR); WbI.set(WfI);
        for (let i = 0; i < B; i++) { yb[i] = yf[i]; eb[i] = ef[i]; }
        See = Sff; Syb = Syf; Sey = Sfy;
        Davg1 = Davg2 = Dvar1 = Dvar2 = 0;
        resetBg = true;
      }
      for (let i = 0; i < B; i++) { out[i] = ef[i]; ygate[i] = yf[i]; }
    }
    if (copied) { Sff = See; Syf = Syb; Sfy = Sey; }

    // пол шума микрофона: следим за минимумом (вниз быстро, вверх ~1,5 дБ/с)
    noiseE = Sdd < noiseE ? 0.7 * noiseE + 0.3 * Sdd : noiseE * (1 + (0.35 * B) / sr);
    const loud = Sdd > 8 * noiseE && Syf > 8 * noiseE; // эхо заметно выше шума — есть что сравнивать
    // «сломан»: остаток больше микрофона или почти целиком повторяет оценку эха
    const corr = Syf > 0 && Sff > 0 ? (Sfy * Sfy) / (Sff * Syf) : 0;
    const broken = refActive && loud && Syf > 0.05 * Sdd && (Sff > BROKEN_RATIO * Sdd || (adapted && corr > CORR_BROKEN && Sff > (DT_RATIO * Syf) / erleLin));
    brokenCnt = broken ? brokenCnt + 1 : 0;
    if (brokenCnt >= 2) brokenHold = blk(BROKEN_HOLD_S);
    else if (brokenHold > 0) brokenHold--;

    // новый звук опоры (у прямого звука): фильтр его ещё не знает, остаток вырастет — это не игра ребёнка
    const xNew = Math.max(Sxx, XE[slotOf(1) < 0 ? 0 : slotOf(1)]);
    if (xNew > NOVELTY_RATIO * refSlow + B * ACTIVE) novelty = blk(NOVELTY_HOLD_MS / 1000);
    else if (novelty > 0) novelty--;
    refSlow = xNew > refSlow ? 0.5 * refSlow + 0.5 * xNew : 0.9 * refSlow + 0.1 * xNew;
    // «двойной разговор»: остаток намного больше обычного для этого фильтра (по измеренной ERLE)
    // (на новом звуке опоры остаток вырастает и без ребёнка — там «двойной разговор» не ищем, см. NOVELTY_GUARD)
    const dtInst = adapted && refActive && !broken && (novelty === 0 || !NOVELTY_EXEMPT) && Sff > DT_RATIO * (Syf / erleLin) + 4 * noiseE;
    if (dtInst) dtHang = 3; else if (dtHang > 0) dtHang--;
    const dt = dtHang > 0;
    dtRun = dt ? dtRun + 1 : 0;
    state.doubleTalk = dt;

    // быстрая ERLE решает, учиться ли быстро (фильтр не работает) или осторожно (переменный шаг)
    if (refActive && !dt && saturated === 0 && Sdd > 8 * noiseE) {
      fNum = lamF * fNum + Sdd;
      fDen = lamF * fDen + Sff;
      erleFast = 10 * Math.log10((fNum + 1e-20) / (fDen + 1e-20));
      if (!adapted && erleFast >= LEARN_OFF_DB && sumAdapt > P / 2) adapted = true;
      // снимок хорошо работающего фильтра: при смене задержки он — гипотеза «комната та же»
      if (adapted && erleFast >= CONVERGED_DB + 5 && brokenHold === 0 && !broken && nb % blk(0.25) === 0) { WgR.set(WfR); WgI.set(WfI); goodValid = true; }
      else if (adapted && erleFast < LEARN_ON_DB) { adapted = false; sumAdapt = 0; }
    }
    // ERLE по блокам, где звучит только эхо
    if (refActive && !dt && brokenHold === 0 && saturated === 0 && Sdd > 8 * noiseE) {
      erleNum = lam * erleNum + Sdd;
      erleDen = lam * erleDen + Sff;
      state.erleDb = 10 * Math.log10((erleNum + 1e-20) / (erleDen + 1e-20));
      erleLin = Math.min(1000, Math.max(1, (erleNum + 1e-20) / (erleDen + 1e-20)));
      if (adapted && state.erleDb >= CONVERGED_DB) everConverged = true;
    }

    // выход для гейта: оценка остаточного эха
    if (!everConverged || brokenHold > 0) {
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
    state.converged = everConverged && brokenHold === 0;
    debug.Sdd = Sdd; debug.Sff = Sff; debug.Syf = Syf; debug.See = See; debug.copied = copied; debug.resetBg = resetBg;
    debug.broken = broken; debug.novelty = novelty; debug.erleLin = erleLin; debug.dt = dt; debug.adapted = adapted; debug.erleFast = erleFast; debug.mode = brokenHold > 0 || !everConverged ? 1 : 0;

    // спектр ошибки фонового фильтра — для градиента
    for (let i = 0; i < B; i++) { tbuf[i] = 0; tbuf[B + i] = eb[i]; }
    fft.forward(tbuf, ER, EI);

    // шаг адаптации: нормированный по бинам (PNLMS), заморозка при тишине опоры, перегрузке и «двойном разговоре»
    frozen = !refActive || saturated > 0 || (dt && brokenHold === 0);
    let factor = 1;
    if (frozen && refActive && saturated === 0 && dtRun > blk(LONG_DT_S)) { frozen = false; factor = 0.3; } // долгая «игра вместе»: учимся медленно
    debug.frozen = frozen;
    if (frozen) return;
    power.fill(0); // знаменатель: энергия опоры во всех разбиениях с весами prop
    for (let p = 0; p < P; p++) {
      const s = slotOf(p);
      if (s < 0) break;
      const xb = s * K, g = prop[p];
      for (let j = 0; j < K; j++) power[j] += g * (XR[xb + j] * XR[xb + j] + XI[xb + j] * XI[xb + j]);
    }
    let m = 0;
    for (let j = 0; j < K; j++) m += power[j];
    const reg = (NORM_REG * m) / K + eps;
    // если остаток намного громче опоры (вероятно, не эхо) — шаг меньше
    const rate = factor * STEP * Math.min(1, (4 * spanE) / Math.max(See, B * 1e-10));
    for (let j = 0; j < K; j++) mu[j] = rate / (power[j] + reg);
    if (adapted && novelty > 0) {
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
          const xr = XR[xb + j], xi = XI[xb + j], er = ER[j], ei = EI[j], m = mu[j] * g;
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
    tracker.work();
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

  // ---- стадия 3: ограничение градиента (по очереди), решение о сдвиге опоры, состояние ----
  function stage3() {
    if (!frozen) {
      constrain(WbR, WbI, 0);
      for (let c = 0; c < CONSTRAIN_PER_BLOCK && P > 1; c++) { constrain(WbR, WbI, rr); rr = rr + 1 >= P ? 1 : rr + 1; }
    }
    const ts = tracker.state;
    if (ts.delayMs !== null) {
      const Ds = (ts.delayMs * sr) / 1000;
      const resid = Ds - Dref;
      if (Math.abs(resid - marginS) > tolS) realign(Math.max(0, Math.min(maxDref, Math.round(Ds - marginS))));
      preTaps = Math.max(0, Math.floor(Ds - Dref - (PRE_GUARD_MS * sr) / 1000));
    } else preTaps = 0;
    state.delayMs = ts.delayMs;
    state.confidence = ts.confidence;
    state.offsetMs = (Dref * 1000) / sr;
  }

  function step(s) {
    if (!enabled) return;
    if (s === 0) stage0();
    else if (s === 1) stage1();
    else if (s === 2) stage2();
    else stage3();
  }

  function read(outBlk, echoBlk) {
    if (!enabled) return;
    for (let i = 0; i < B; i++) { outBlk[i] = out[i]; echoBlk[i] = echo[i]; }
  }

  function processBlock(mic, ref, outBlk, echoBlk, off = 0) {
    load(mic, ref, off);
    for (let s = 0; s < AEC_STAGES; s++) step(s);
    for (let i = 0; i < B; i++) { outBlk[off + i] = out[i]; echoBlk[off + i] = echo[i]; }
  }

  /** Обработка целых сигналов (длина кратна блоку). Выход без задержки: out[i] соответствует mic[i]. */
  function process(mic, ref) {
    if (mic.length % B !== 0 || ref.length !== mic.length) throw new RangeError(`Длина должна быть кратна ${B} и одинакова у входов`);
    const o = new Float32Array(mic.length), e = new Float32Array(mic.length);
    for (let off = 0; off < mic.length; off += B) processBlock(mic, ref, o, e, off);
    return { out: o, echo: e };
  }

  reset();
  return {
    blockSize: B,
    partitions: P,
    stages: AEC_STAGES,
    state,
    debug,
    load,
    step,
    read,
    process,
    processBlock,
    reset,
    get enabled() { return enabled; },
    set enabled(v) { enabled = Boolean(v); },
  };
}

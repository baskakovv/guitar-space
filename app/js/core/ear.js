// «Ухо»: находит щипки и их высоту в потоке микрофона. Чистая логика, без Web Audio.
//
// Раньше щипок искали по скачку общей громкости, а высоту — по одному периоду (YIN). Гитара так не слышна: прошлая струна
// ещё звенит, скачка нет, а в смеси двух струн нет одного периода. Здесь — по спектру:
// 1. Щипок — это НОВЫЙ звук: растут частоты, которых 30 мс назад не было (звон только спадает). Порог — от шума комнаты и
//    от того, что уже звенит, а не от постоянного числа: тихая игра и тихий микрофон планшета годятся.
// 2. Высота — по новому звуку: спектр после щипка минус спектр до него (звон прошлых струн) минус эхо игры (оценка
//    подавителя эха в каждой частоте). Из кандидатов побеждает тот, чьи обертоны объясняют новый звук и сами все на месте.
// 3. Подсказка шага (hint — какие ноты сейчас ждут) решает только спорные случаи: задели соседнюю струну, октава.
import { createRealFFT } from './fft.js';

const N1 = 2048, HOP = 512; // кадр поиска щипка (43 мс) и шаг (11 мс)
const N2 = 4096, PAD = 8192; // кадр высоты (85 мс), дополненный нулями: шаг частоты ≈ 6 Гц
const LAG = 3; // с чем сравниваем: кадр на 32 мс раньше
const F_LO = 75, F_HI = 5000;
const ECHO_K = 4; // поиск щипка: запас к оценке эха по мощности (6 дБ) в каждой частоте
const ECHO_FREE = 1, ECHO_APP = 6; // высота: запас к эху на частотах, где игра сейчас молчит, и где звучат её ноты
const APP_WANT = 0.1, APP_PEAK = 0.5; // обертон, общий с нотой игры, почти не свидетель: ни за, ни против
const NOISE_K = 1.6; // рост против шума комнаты
const RING_K = 0.12; // рост против того, что уже звенит
const WEAK = 0.5; // слабый щипок (доля порога): берём условно — только если у него нашлась высота
const DRIFT = 15; // центов: высота чужой (не ожидаемой) ноты за 43 мс — у струны стоит, у голоса плывёт
const DRIFT_H = 6, DRIFT_MIN = 0.01, DRIFT_NTH = 1; // по стольким обертонам, не тише; какой по счёту из самых устойчивых
const OTHER_SCORE = 0.6, SURE = 0.8, HINT_DRIFT = 60;
// Весь новый звук против всей оценки эха в том же кадре, дБ: остаток эха даёт около −4, струна ребёнка — от 2 и выше (95 %
// из 521 ноты на стенде). Запас тем больше, чем меньше веры: нота, которую ждут; она же, но узнана неуверенно; нежданная.
const OVER_HINT = -1, OVER_UNSURE = 3, OVER_OTHER = 8;
const OVER_APP = 0.25; // эхо на частотах известных нот игры в этом счёте почти не участвует: там свой запас (ECHO_APP)
const REFRACTORY = 0.09; // с между щипками
const TRIES = [0.095, 0.13, 0.18]; // с после щипка: когда пробуем назвать высоту
const PRE_GAP = 0.012, POST_GAP = 0.006; // края кадров «до» и «после» отступают от самого щипка
const MIC_LO = 260; // ниже маленький микрофон слышит всё хуже: тихие обертоны там — не «пропавшие»
const STRETCH = [0, 2e-4, 5e-4]; // толстая струна «растягивает» обертоны: k-й стоит на k·f·√(1 + B·k²)
const OK_SCORE = 0.6, HINT_SCORE = 0.35, HINT_SHARE = 0.6;
const PEAK_MIN = 5e-3, PEAK_POW = 0.45, PEAK_HI = 4000, MISS = 4e-4;
const CENTS_STEP = 20, MIN_F = 80, MAX_F = 1250; // от ми шестой струны (82 Гц): ниже — уже не гитара
// У низкой ноты обертоны стоят так густо, что ими «объясняется» и остаток эха: нежданной — веры меньше, пока игра слышна
const LOW_F = 160, LOW_SCORE = 0.85, LOW_OVER = 25;

/** Настройки по умолчанию; tune в createEar меняет любую — для стендов. */
export const DEF = { ECHO_K, ECHO_FREE, ECHO_APP, APP_WANT, APP_PEAK, NOISE_K, RING_K, OK_SCORE, HINT_SCORE, HINT_SHARE, PEAK_MIN, PEAK_POW, PEAK_HI, MISS, WEAK, DRIFT, OTHER_SCORE, SURE, HINT_DRIFT, DRIFT_H, DRIFT_MIN, DRIFT_NTH, OVER_HINT, OVER_UNSURE, OVER_OTHER, OVER_APP, LOW_SCORE };
const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
export const centsOf = (f, ref) => 1200 * Math.log2(f / ref);

export function createEar({ sampleRate: sr, debug = null, tune = null } = {}) {
  const T = { ...DEF, ...tune };
  const fft1 = createRealFFT(N1), w1 = hann(N1), b1 = new Float64Array(N1), re1 = new Float64Array(fft1.bins), im1 = new Float64Array(fft1.bins);
  const fft2 = createRealFFT(PAD), w2 = hann(N2), b2 = new Float64Array(PAD), re2 = new Float64Array(fft2.bins), im2 = new Float64Array(fft2.bins);
  const kLo = Math.max(2, Math.floor((F_LO * N1) / sr)), kHi = Math.min(N1 / 2 - 2, Math.ceil((F_HI * N1) / sr));
  const K = kHi - kLo + 1, hist = Array.from({ length: LAG + 1 }, () => new Float64Array(K));
  const noise = new Float64Array(K).fill(-1);
  const bin2 = sr / PAD;
  const K2 = Math.min(fft2.bins - 2, Math.ceil((F_HI * 1.3) / bin2));
  let last = null; // абсолютный отсчёт конца последнего кадра
  let frames = 0, prevFlux = 0, prevRatio = 0, armed = true;
  let lastAttack = -Infinity;
  let pend = []; // щипки, у которых ещё нет высоты

  /** Амплитудный спектр кадра длины N1, кончающегося в позиции end буфера, минус эхо. */
  function frameMag(buf, echo, end, out) {
    const at = end - N1;
    for (let i = 0; i < N1; i++) b1[i] = (buf[at + i] ?? 0) * w1[i];
    fft1.forward(b1, re1, im1);
    for (let k = 0; k < K; k++) { const a = re1[kLo + k], b = im1[kLo + k]; out[k] = a * a + b * b; }
    if (echo) {
      for (let i = 0; i < N1; i++) b1[i] = (echo[at + i] ?? 0) * w1[i];
      fft1.forward(b1, re1, im1);
      for (let k = 0; k < K; k++) { const a = re1[kLo + k], b = im1[kLo + k]; out[k] = Math.max(0, out[k] - T.ECHO_K * (a * a + b * b)); }
    }
    for (let k = 0; k < K; k++) out[k] = (Math.sqrt(out[k]) * 4) / N1;
  }

  /** Мощность по частотам кадра высоты [from, from+N2) (амплитуда синуса 1 → 1). */
  function power(buf, from, out) {
    b2.fill(0);
    for (let i = 0; i < N2; i++) { const j = from + i; b2[i] = j >= 0 && j < buf.length ? buf[j] * w2[i] : 0; }
    fft2.forward(b2, re2, im2);
    const s = (4 / N2) ** 2;
    for (let k = 0; k < K2; k++) out[k] = s * (re2[k] * re2[k] + im2[k] * im2[k]);
    return out;
  }
  const pPre = new Float64Array(K2), pPost = new Float64Array(K2), pEcho = new Float64Array(K2), fresh = new Float64Array(K2), here = new Float64Array(K2), mask = new Uint8Array(K2);

  /** Сильнейший бин массива a около частоты f (±1,6 % и ±1 бин) → [значение, бин]. */
  function near(a, f) {
    const lo = Math.max(1, Math.floor((f * 0.986) / bin2)), hi = Math.min(K2 - 2, Math.ceil((f * 1.016) / bin2));
    let v = 0, at = -1;
    for (let k = lo; k <= hi; k++) if (a[k] > v) { v = a[k]; at = k; }
    return [v, at];
  }
  const peakFreq = (a, k) => { // вершина пика по трём точкам
    const x = Math.sqrt(a[k - 1]), y = Math.sqrt(a[k]), z = Math.sqrt(a[k + 1]), d = x + z - 2 * y;
    return (k + (d ? Math.max(-0.5, Math.min(0.5, (x - z) / (2 * d))) : 0)) * bin2;
  };

  /** Высота щипка: buf/echo — снимок, at — щипок, end — сколько отсчётов уже есть. */
  function name(buf, echo, at, hint, app, { blind = false, weak = false } = {}) {
    const from = at + Math.round(POST_GAP * sr);
    power(buf, at - Math.round(PRE_GAP * sr) - N2, pPre);
    power(buf, from, pPost);
    if (echo) power(echo, from, pEcho); else pEcho.fill(0);
    mask.fill(0);
    for (const f of app ?? []) for (let h = 1; h <= 8; h++) for (let k = Math.max(0, Math.floor((h * f * 0.985) / bin2) - 1); k <= Math.min(K2 - 1, Math.ceil((h * f * 1.015) / bin2) + 1); k++) mask[k] = 1;
    let top = 0, newSum = 0, echoSum = 0;
    for (let k = 0; k < K2; k++) {
      const n = noiseAt(k);
      if (k * bin2 > F_LO) echoSum += pEcho[k] * (mask[k] ? T.OVER_APP : 1);
      here[k] = Math.max(0, pPost[k] - (mask[k] ? T.ECHO_APP : T.ECHO_FREE) * pEcho[k] - 6 * n * n);
      fresh[k] = Math.max(0, here[k] - 1.15 * pPre[k]);
      if (k * bin2 > F_LO) newSum += fresh[k];
      if (fresh[k] > top) top = fresh[k];
    }
    if (!(top > 0)) return null;
    // пики нового звука; вес — корень амплитуды: один громкий обертон не решает всё
    const peaks = [];
    let sum = 0;
    for (let k = Math.ceil(F_LO / bin2); k < K2 - 1 && k * bin2 < T.PEAK_HI; k++) {
      const v = fresh[k];
      if (v > top * T.PEAK_MIN && v >= fresh[k - 1] && v > fresh[k + 1]) { const w = v ** T.PEAK_POW * (mask[k] ? T.APP_PEAK : 1); peaks.push({ f: peakFreq(fresh, k), w }); sum += w; }
    }
    if (!peaks.length) return null;
    const scoreB = (f, B) => {
      const part = (h) => h * f * Math.sqrt(1 + B * h * h), hMax = f < 160 ? 24 : 12;
      let expl = 0, got = 0, want = 0, hTop = 0;
      for (const p of peaks) {
        const h0 = Math.round(p.f / f);
        for (let h = Math.max(1, h0 - 1); h <= Math.min(hMax, h0); h++) if (Math.abs(p.f / part(h) - 1) < 0.005 + 0.0003 * Math.min(h, 12) + 3 / p.f) { expl += p.w; break; }
      }
      const lv = [], mk = [];
      for (let h = 1; h <= 6 && h * f < 4200; h++) { const v = near(here, part(h))[0]; lv.push(v); mk.push(mask[Math.min(K2 - 1, Math.round(part(h) / bin2))]); if (v > hTop) hTop = v; }
      lv.forEach((v, i) => {
        const f1 = (i + 1) * f, w = (i < 4 ? 1 : 0.5) * Math.min(1, Math.max(0.1, (f1 / MIC_LO) ** 2)) * (mk[i] ? T.APP_WANT : 1);
        want += w;
        got += w * Math.min(1, Math.sqrt(v / (hTop * T.MISS + 1e-30)));
      });
      return (expl / sum) * (want ? (got / want) : 0);
    };
    let bend = 0; // растяжение, с которым посчитан последний score
    const score = (f) => {
      let top1 = -1;
      for (const B of f < 260 ? STRETCH : [0]) { const v = scoreB(f, B); if (v > top1 + 0.01) { top1 = v; bend = B; } }
      return top1;
    };
    let best = null;
    for (let f = MIN_F; f < MAX_F; f *= 2 ** (CENTS_STEP / 1200)) { const s = score(f); if (!best || s > best.s) best = { f, s, B: bend }; }
    const tune = (c) => { // точная высота — по обертонам
      let a = 0, b = 0;
      for (let h = 1; h <= 6; h++) { const st = h * Math.sqrt(1 + (c.B ?? 0) * h * h), [v, k] = near(here, st * c.f); if (k > 0 && v > top * 3e-3) { const pf = peakFreq(here, k) / st; if (Math.abs(centsOf(pf, c.f)) < 45) { const w = Math.sqrt(v) * h; a += w * pf; b += w; } } }
      return b ? a / b : c.f;
    };
    let pick = best.s >= T.OK_SCORE ? best : null, hinted = false, hb = null;
    if (hint?.length) {
      for (const m of hint) for (let c = -50; c <= 50; c += 10) { const f = 440 * 2 ** ((m - 69 + c / 100) / 12), s = score(f); if (!hb || s > hb.s) hb = { f, s, B: bend }; }
      if (hb && hb.s >= T.HINT_SCORE && hb.s >= T.HINT_SHARE * best.s) { pick = hb; hinted = true; }
    }
    const over = echoSum > 0 ? 10 * Math.log10((newSum + 1e-20) / echoSum) : Infinity;
    // чужая нота (не та, которую ждут): сама игра или голос рядом — не ошибка ребёнка
    if (pick && !hinted && ((app ?? []).some((f) => [0.5, 1, 2, 3].some((h) => Math.abs(centsOf(pick.f, f * h)) < 60)) || drift(buf, from, pick.f) > T.DRIFT || pick.s < Math.max(weak ? 0.75 : T.OTHER_SCORE, pick.f < LOW_F && over < LOW_OVER ? T.LOW_SCORE : 0))) pick = null;
    if (pick && hinted && pick.s < T.SURE && drift(buf, from, pick.f) > T.HINT_DRIFT) pick = null;
    // эхо есть, а оценки его нет: нота, которую сейчас играет сама игра, — её, даже если шаг ждёт такую же
    if (pick && blind && (app ?? []).some((f) => Math.abs(centsOf(pick.f, f)) < 60)) pick = null;
    if (pick && over < (!hinted ? T.OVER_OTHER : pick.s < T.OK_SCORE ? T.OVER_UNSURE : T.OVER_HINT)) pick = null;
    debug?.({ kind: 'name', best, pick, hinted, over });
    return { freq: pick ? tune(pick) : null, score: pick?.s ?? best.s };
  }
  /** Насколько уплыла высота f между началом и концом кадра высоты, центов. Голос ведёт все обертоны разом; у струны
   *  отдельный обертон может «гулять» из-за биений с прошлой звенящей струной, но хоть несколько стоят на месте. */
  function drift(buf, from, f) {
    const at = (off) => {
      b2.fill(0);
      for (let i = 0; i < N1; i++) b2[i] = (buf[from + off + i] ?? 0) * w1[i];
      fft2.forward(b2, re2, im2);
      for (let k = 0; k < K2; k++) pPre[k] = re2[k] * re2[k] + im2[k] * im2[k];
      const r = [];
      for (let h = 1; h <= T.DRIFT_H; h++) { const [v, k] = near(pPre, h * f); r.push({ v, f: k > 0 ? peakFreq(pPre, k) : 0 }); }
      return r;
    };
    const a = at(0), b = at(N2 - N1), top = Math.max(...a.map((x) => x.v));
    const d = a.flatMap((x, i) => (x.v > top * T.DRIFT_MIN && x.f > 0 && b[i].f > 0 ? [Math.abs(centsOf(b[i].f, x.f))] : [])).sort((x, y) => x - y);
    return d.length ? d[Math.min(d.length - 1, T.DRIFT_NTH)] : Infinity;
  }
  function noiseAt(k2) { const k = Math.round((k2 * bin2 * N1) / sr) - kLo; const v = noise[Math.max(0, Math.min(K - 1, k))]; return v > 0 ? v * Math.SQRT1_2 : 0; }

  return {
    /**
     * Новый снимок: buf (и echo, если есть) — последние отсчёты, последний имеет абсолютный номер now.
     * opts.hint — midi ожидаемых нот; opts.app(at) — частоты нот, которые у щипка at слышны от самой игры; blind — эхо есть, а оценки его нет; → [{at, freq|null, strength, score}], at — абсолютный отсчёт щипка.
     */
    feed(buf, echo, now, { hint = null, app = null, blind = false } = {}) {
      const out = [], n = buf.length;
      if (last === null || now - last > n - N1 - HOP || now < last) { last = now - HOP; frames = 0; pend = []; }
      while (last + HOP <= now) {
        last += HOP;
        const end = n - (now - last), cur = hist[frames % (LAG + 1)], old = hist[(frames + 1) % (LAG + 1)];
        frameMag(buf, echo, end, cur);
        frames++;
        if (frames <= LAG) { for (let k = 0; k < K; k++) noise[k] = noise[k] < 0 ? cur[k] : Math.min(noise[k], cur[k]); continue; }
        let flux = 0, ring = 0, floor = 0;
        for (let k = 0; k < K; k++) {
          const o = Math.max(old[k], k ? old[k - 1] : 0, k < K - 1 ? old[k + 1] : 0);
          if (cur[k] > o) flux += cur[k] - o;
          ring += old[k]; floor += noise[k];
          noise[k] += (cur[k] - noise[k]) * (cur[k] < noise[k] ? 0.1 : 0.0015);
        }
        const need = T.NOISE_K * floor + T.RING_K * ring + 1e-6, ratio = flux / need;
        const at = last - Math.round(0.008 * sr);
        if (armed && at - lastAttack >= REFRACTORY * sr && (ratio > 1 || (ratio > T.WEAK && flux > prevFlux && prevRatio < 0.3 * T.WEAK + 0.35 * ratio))) {
          armed = false; lastAttack = at;
          pend.push({ at, strength: ratio, flux, tries: 0 });
        } else if (!armed) {
          const p = pend[pend.length - 1];
          if (p && p.at === lastAttack && ratio > p.strength) p.strength = ratio;
          if (flux < 0.5 * prevFlux || ratio < 0.7) armed = true;
        }
        prevRatio = ratio; prevFlux = flux;
      }
      pend = pend.filter((p) => {
        while (p.tries < TRIES.length && now >= p.at + Math.round(TRIES[p.tries] * sr)) {
          p.tries++;
          const r = name(buf, echo, n - (now - p.at), hint, app?.(p.at) ?? null, { blind, weak: p.strength < 1 });
          if (r?.freq) { out.push({ at: p.at, freq: r.freq, strength: p.strength, score: r.score }); return false; }
          p.best = r;
        }
        if (p.tries >= TRIES.length) { if (p.strength >= 1) out.push({ at: p.at, freq: null, strength: p.strength, score: p.best?.score ?? 0 }); return false; }
        return true;
      });
      return out;
    },
    /** Источник сменился: и «до», и шум комнаты — от другого сигнала. */
    reset() { last = null; frames = 0; pend = []; armed = true; prevFlux = prevRatio = 0; noise.fill(-1); },
  };
}

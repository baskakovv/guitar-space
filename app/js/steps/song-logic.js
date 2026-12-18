// Чистая логика шага «песня»: метки времени, ждущий режим, повтор кусочка, советы по темпу, рекорд, пальцы, расписание звуков,
// выступление (порог, лесенка темпа, отсчёт, строгая оценка).
import { GAIN as BAND_GAIN, RING } from '../core/band.js';
import { WINDOW_MS, judgeSong, estimateLatency } from '../core/judge.js';
import { passesGate, resolveLatencyMs, countIn, failAdvice } from '../core/perform.js';
import { kidPlayed } from '../core/match.js';
import { isQuotaError } from '../store/album.js';
import { suggest, slower } from '../core/tempo.js';
import { parseSF, freqToMidi } from '../core/notes.js';
import { fingerFor, defaultFingerMap } from '../ui/visuals/geometry.js';

// ---------- рано / вовремя / поздно ----------
/** Ошибка errMs = момент атаки − момент ноты (минус — рано). Окно то же, что у judgeSong; «вовремя» — внутри трети окна. */
/** Что уже было в этом уроке (вступление шага, показ «Смотри», «Теперь репетиция», пройденная репетиция) — память на app.
 *  Повтор шага не проигрывает всё сначала (папа: «показ один раз за урок, дальше сразу играешь»). Живёт SEEN_MS: назавтра — снова показ. */
export const SEEN_MS = 3 * 3600 * 1000;
export function wasSeen(app, key, now = Date.now()) { const t = app?.seen?.get?.(key); return t != null && now - t < SEEN_MS; }
export function markSeen(app, key, now = Date.now()) { if (app) (app.seen ??= new Map()).set(key, now); }

export function classifyTiming(errMs, windowMs = WINDOW_MS) {
  if (!Number.isFinite(errMs) || Math.abs(errMs) > windowMs) return null;
  if (Math.abs(errMs) <= windowMs / 3) return 'ok';
  return errMs < 0 ? 'early' : 'late';
}

/** Ближайшая ещё не занятая нота в окне вокруг атаки → {idx, errMs} или null. freq — высота щипка: сначала ищем ноту этой
 *  высоты (ребёнок опоздал — соседняя ближе, но сыграна эта), но не дальше SAME_PITCH_SHARE доли: при неизвестной задержке
 *  окно бывает в целую долю, и нота, сыгранная вместо соседней, не должна сойти за верную. Нет такой — просто ближайшую. */
const SAME_PITCH_SHARE = 0.7;
export function matchOnset({ events, used, tMs, startMs, msPerBeat, latencyMs = 0, windowMs = WINDOW_MS, freq = null }) {
  if (freq > 0) {
    const same = new Set(used);
    events.forEach((ev, i) => { if (!pitchOk(freq, ev)) same.add(i); });
    const m = matchOnset({ events, used: same, tMs, startMs, msPerBeat, latencyMs, windowMs: Math.min(windowMs, SAME_PITCH_SHARE * msPerBeat) });
    if (m) return m;
  }
  let best = null;
  events.forEach((ev, i) => {
    if (used.has(i)) return;
    const err = tMs - (startMs + ev.beat * msPerBeat + latencyMs);
    if (Math.abs(err) <= windowMs && (!best || Math.abs(err) < Math.abs(best.errMs))) best = { idx: i, errMs: err };
  });
  return best;
}

/** Щипок ухо называет через столько после удара (core/ear.js). */
const HEARD_AFTER_MS = 130, EXPECT_SLACK_MS = 60;
/** Какие ноты мог играть ребёнок в щипке, который ухо разбирает сейчас (подсказка для mic.expect) → [midi]. Сыгранные не ждём. */
export function expectedNow({ events, used, nowMs, startMs, msPerBeat, latencyMs = 0, windowMs = WINDOW_MS }) {
  const t = nowMs - HEARD_AFTER_MS - startMs - latencyMs;
  return events.flatMap((ev, i) => (!used.has(i) && Math.abs(t - ev.beat * msPerBeat) <= windowMs + EXPECT_SLACK_MS ? ev.midis : []));
}

/** Верна ли высота атаки для ноты (как в judgeSong: ±60 центов, без октавы). */
export const pitchOk = (freq, ev) => freq != null && kidPlayed(freq, ev.midis, 60);

// ---------- ждущий режим ----------
/** Ждёт нужную струну на каждой ноте; тайминга и оценки нет. */
export function createWaitLogic(events) {
  let i = 0, hits = 0, wrong = 0, ringing = [];
  // молоточек и сдёргивание щипка не дают: после верной ноты проходим их сами, а их звук за ошибку не считаем
  const step = () => { const idx = i++; ringing = []; while (events[i]?.tech === 'h' || events[i]?.tech === 'p') ringing.push(events[i++]); return idx; };
  return {
    index: () => i,
    expected: () => events[i] ?? null,
    beat: () => (events[Math.min(i, events.length - 1)]?.beat ?? 0),
    feed(freq) {
      const ev = events[i];
      if (!ev || !(freq > 0)) return { kind: 'ignored', idx: i };
      if (pitchOk(freq, ev)) { hits++; return { kind: 'hit', idx: step() }; }
      if (ringing.some((r) => pitchOk(freq, r))) return { kind: 'ignored', idx: i };
      wrong++;
      return { kind: 'wrong', idx: i };
    },
    /** Ручное «Получилось ✓»: засчитать текущую ноту как верную и пойти дальше (без микрофона). */
    confirm() {
      if (i >= events.length) return { kind: 'ignored', idx: i };
      hits++;
      return { kind: 'hit', idx: step() };
    },
    isHit: (k) => k < i,
    isDone: () => i >= events.length,
    stats: () => ({ hits, wrong }),
  };
}

// ---------- повтор кусочка ----------
/** Тап по номерам тактов: первый — один такт, второй — диапазон, тап по выбранному одному — снять, иначе новый выбор. */
export function toggleLoopBar(sel, i, n) {
  if (!Number.isInteger(i) || i < 0 || i >= n) return null;
  if (!sel) return [i, i];
  const [a, b] = sel;
  if (a === b) return i === a ? null : [Math.min(a, i), Math.max(a, i)];
  return [i, i];
}
/** Параметры timeline() для круга pass: те же такты; счёт — на первом круге и там, где есть затакт (он живёт внутри счёта). */
export function loopPass(pass, range, song) {
  const bars = countIn(song?.meter?.[0] ?? 4).bars;
  if (!range) return { countInBars: bars };
  const withPickup = Boolean(song?.pickup) && range[0] === 0;
  return { bars: [range[0], range[1]], countInBars: pass === 0 || withPickup ? bars : 0 };
}

// ---------- темп ----------
/** Большой гриф (разучивание) или обычный: только «Жду» и «Кусочек» вне выступления. */
export const sceneView = (practice, perform) => !perform && (practice === 'wait' || practice === 'loop');

/** Совет по итогам прогона: suggest получает base, иначе «вернуться» не сработает никогда. */
export function tempoAdvice({ accuracy, tempo, base, min = 0 }) {
  const action = suggest(accuracy, tempo, base);
  const less = Math.max(min, slower(tempo)); // min — нижний предел ползунка (50 % темпа песни)
  if (action === 'slower') return less < tempo ? { action, tempo: less, line: 'tempoSlower' } : { action: null, tempo, line: null };
  if (action === 'back') return { action, tempo: base, line: 'tempoBack' };
  return { action: null, tempo, line: null };
}

// ---------- рекорд ----------
export function bestRecord(prev, { accuracy, tempo }) {
  if (prev && (prev.accuracy > accuracy || (prev.accuracy === accuracy && prev.tempo >= tempo))) return prev;
  return { accuracy, tempo, stars: accuracy >= 0.85 ? 3 : accuracy >= 0.6 ? 2 : 1 };
}

// ---------- пальцы и подписи ----------
const stringOf = (e) => parseSF(e.sf[0]).string;
/** Карта пальцев по струнам. Только открытые «в/н» (1-я и 3-я) → {3:'p', 1:'im'}; иначе по струне, как в R3. */
export const defaultFinger = defaultFingerMap; // одна карта пальцев для песни и для дорожки (geometry.js)
/** Палец на каждой ноте партии (im чередуется непрерывно по всем нотам струны). */
export function songFingers(events, spec) {
  const plucked = (e) => e.tech !== 'h' && e.tech !== 'p'; // у молоточка и сдёргивания щипка нет
  const f = fingerFor(spec, events.filter(plucked).map(stringOf), 1);
  let k = 0;
  return events.map((e) => (plucked(e) ? f[k++] : null));
}
// ---------- расписание звуков ----------
const GAIN = { melody: 0.22, bass: 0.28, pad: 0.1, extra: 0.1 };
/**
 * Что играет приложение: оркестр (клики, мелодия, бас, пэд), при kidPlays — ещё партия ребёнка (щипок),
 * при double — удвоение партии колокольчиком на октаву выше. Ждущий режим молчит целиком.
 * band — партии спасённых музыкантов (core/band.js): барабаны заменяют щелчки (кроме счёта), контрабас — прежний бас,
 * скрипка сама ведёт мелодию, если она есть в песне.
 * → [{beat, kind:'click'|'pluck'|'bell'|'band', midi, dur, gain, accent, inst?, hit?}] — всё уйдёт через synth и транспорт.
 */
export function scheduleItems({ orch = [], events = [], kidPlays = false, double = false, wait = false, silent = false, band = [], countInBeats = 0 }) {
  if (wait) return [];
  const out = [], plays = new Set(silent ? [] : band.map((b) => b.inst)), tune = plays.has('violin') && orch.some((o) => o.voice === 'melody');
  if (!silent) for (const b of band) if (!(tune && b.inst === 'violin')) out.push({ beat: b.beat, kind: 'band', inst: b.inst, hit: b.hit ?? null, midi: b.midi ?? RING[b.hit] ?? 0, dur: b.durBeats, gain: b.gain, accent: false });
  for (const o of orch) {
    if (silent && o.voice !== 'click') continue; // «Сам» без оркестра: слышен только тихий метроном
    if ((o.voice === 'click' && plays.has('drums') && o.beat >= countInBeats) || (o.voice === 'bass' && plays.has('bass'))) continue;
    if (tune && o.voice === 'melody') { out.push({ beat: o.beat, kind: 'band', inst: 'violin', hit: null, midi: o.midi, dur: o.durBeats, gain: BAND_GAIN.tune, accent: false }); continue; }
    if (o.voice === 'click') out.push({ beat: o.beat, kind: 'click', midi: 0, dur: 0.1, gain: 0.2, accent: Boolean(o.accent) });
    else out.push({ beat: o.beat, kind: 'pluck', midi: o.midi, dur: Math.min(o.durBeats, 1.5), gain: GAIN[o.voice] ?? 0.2, accent: false });
  }
  for (const e of events) for (const m of e.midis) {
    if (kidPlays) out.push({ beat: e.beat, kind: 'pluck', midi: m, dur: e.durBeats, gain: 0.3, accent: false });
    if (double) out.push({ beat: e.beat, kind: 'bell', midi: m + 12, dur: Math.max(0.5, e.durBeats), gain: 0.22, accent: false });
  }
  return out.sort((a, b) => a.beat - b.beat);
}

/** Сколько тактов в форме песни на уровне. */
export function formLength(song, level) {
  const f = song.form;
  if (Array.isArray(f)) return f.length;
  if (f && Array.isArray(f[level])) return f[level].length;
  return song.bars[level].length;
}

/** Рекорд ведётся только за песню целиком (куски тактов — тренировка). */
export function isFullSong(song, level, bars) {
  return !bars || (bars[0] === 0 && bars[1] >= formLength(song, level) - 1);
}
/** Номер такта (как на чипах «Такты») для первого такта после счёта на дорожке. Затакт — «0». */
export function firstBarNo(song, bars) {
  const from = bars ? bars[0] : 0;
  const f0 = song.pickup && from === 0 ? 1 : from;
  return song.pickup ? f0 : f0 + 1;
}
/** Режим по умолчанию: «Вместе», пока по песне и уровню нет рекорда; step.double (true/false) перекрывает. */
export function defaultTogether({ record, double } = {}) {
  if (typeof double === 'boolean') return double;
  return !record;
}

// ---------- защита от утечки: оркестр и колокольчик не считаются игрой ребёнка ----------
/** Звуки приложения, которые могут утечь в микрофон: [{tSec, midi}] (щипки оркестра и колокольчик, без щелчков). */
export function leakItems(items, startMs, msPerBeat) {
  return items.filter(i => i.kind !== 'click' && i.midi > 0).map(i => ({ tSec: (startMs + i.beat * msPerBeat) / 1000, midi: i.midi }));
}
/**
 * Отбрасывает атаку, если её высота (округлённый MIDI) в пределах ±semis полутона от звука приложения и она в пределах
 * ±windowMs от него, кроме случая, когда она так же близка к ноте, которую ребёнок должен играть в этот момент.
 * onsets [{tMs, freq}], leaks [{tSec, midi}], expected [{tSec, midis}] → onsets без утечек. Атаки без высоты не трогаем.
 * Колокольчик лежит ровно на +12 над партией: его высота — утечка, а собственная нота ребёнка (−12) остаётся.
 */
export function dropLeaks(onsets, leaks, expected, { windowMs = WINDOW_MS, semis = 1 } = {}) {
  const w = windowMs / 1000;
  return onsets.filter(o => {
    if (!(o.freq > 0)) return true;
    const m = Math.round(freqToMidi(o.freq)), t = o.tMs / 1000;
    if (!leaks.some(l => Math.abs(t - l.tSec) <= w && Math.abs(m - l.midi) <= semis)) return true;
    return expected.some(e => Math.abs(t - e.tSec) <= w && e.midis.some(x => Math.abs(m - x) <= semis));
  });
}

/** Атака годится для засчитывания только с высотой: щелчок метронома безвысотный и в счёт не идёт никогда. */
export function isScorableOnset(ev) { return Boolean(ev) && ev.freq > 0; }

/**
 * Итог прогона → прогресс. Рекорд пишется только за «Сам» с оценкой микрофона (verdict) по песне целиком;
 * «Вместе», куски тактов и прогон без микрофона ничего не пишут. record — recordSong из store (передаётся снаружи, модуль остаётся чистым).
 */
export function applySongResult(state, { songId, level, solo, fullSong, verdict, tempo }, record) {
  if (!solo || !fullSong || !verdict) return state;
  return record(state, songId, level, { accuracy: verdict.accuracy, tempo });
}

/**
 * Полный проход «Жду» — это тоже практика: считается как прогон. Режим ожидания после прохода снимается (leaveWait), чтобы следующая
 * «Играть» была «Вместе»/«Сам», как обещает реплика. Звёзд и рекорда нет.
 * В уроке (gated, по умолчанию) «Дальше» он не открывает: порог — выступление на ≥ 2★. Без порога («Мои песни») — когда прогонов набралось.
 */
export function afterWaitPass(out, runs, repeats, { gated = true } = {}) {
  if (out !== 'done') return { runs, showNext: false, leaveWait: false };
  const n = runs + 1;
  return { runs: n, showNext: !gated && n >= repeats, leaveWait: true };
}

/**
 * Карточка «звёзды появятся с микрофоном» после «Сам» без микрофона. Без порога на последнем прогоне «Дальше» показываем сразу;
 * в уроке (gated) — нет: без звёзд порог не пройден (на карточке «🎤 Включить микрофон», пропуск — у папы).
 */
export function noStarsPlan(runs, repeats, { gated = true } = {}) { return { more: runs < repeats, showNext: !gated && runs >= repeats }; }
/** «Дальше» обычной песни после прогона «Сам» с оценкой: когда прогонов набралось (fin), а в уроке ещё и был прогон на ≥ 2★ (best.tempo). */
export function songNextAllowed({ gated, fin, best }) { return Boolean(fin) && (!gated || best?.tempo != null); }

/**
 * Реплики итога одной очередью: speak(lines) говорит их по одной; cancel() (и новый speak) обрывает очередь — устаревшая строка не
 * прозвучит поверх нового прогона. say — ui.say (обещание кончается, когда реплика договорена или оборвана voice.stop()).
 */
export function createSpeaker(say) {
  let token = 0;
  return {
    speak(lines, pose) {
      const my = ++token;
      (async () => { for (const l of lines) { if (my !== token) break; await say(l, pose); } })();
    },
    cancel() { token++; },
  };
}

// ---------- выступление ----------
/** Порог «Дальше» (≥ 2★) только в настоящем уроке (id как K4, Z10): не в тренировке, не в «Моих песнях» (inline S-…), не в listenOnly. */
export function songGate({ training = null, lessonId, listenOnly = false } = {}) {
  return !training && !listenOnly && /^[A-Z]\d+$/.test(lessonId ?? '');
}
/** «Дальше» после выступления: в тренировке и на концерте — всегда, в уроке — ≥ 2★ при темпе ≥ 40 (passesGate). */
export function perfNextAllowed({ inTraining, stars, tempo, concert = false }) { return Boolean(inTraining) || Boolean(concert) || passesGate(stars, tempo); }
/**
 * Кнопки итога после неудачного выступления. advice — третья неудача подряд (failAdvice): «🐢 Помедленнее» (если есть ступень ниже) и
 * «🐾 Порепетировать»; на жёлтом/красном уровне, когда у песни есть зелёный (hasGreen), ещё «🟢 Сыграть зелёным».
 */
export function perfOptions({ failStreak, level, hasGreen, canSlower }) {
  const advice = failAdvice(failStreak) !== null;
  return { advice, slower: advice && Boolean(canSlower), green: advice && Boolean(hasGreen) && level !== 'green' };
}
/** Есть ли у песни зелёный уровень, где помещаются такты шага (bars — [from, to] в тактах формы или нет). formLen — formLength(song, 'green'). */
export function hasGreenLevel(song, bars, formLen) {
  return Array.isArray(song?.bars?.green) && (!bars || bars[1] < formLen);
}
/** После выступления на ступени idx: ≥ 2★ и есть ступень выше — предложить «Быстрее» (idx — ступень для «Быстрее»), иначе idx тот же. */
export function nextLadderStep(ladder, idx, stars) {
  const offerFaster = stars >= 2 && idx < ladder.length - 1;
  return { idx: offerFaster ? idx + 1 : idx, offerFaster };
}
/** «🐢 Помедленнее»: ступень вниз, ниже нижней не уходит. */
export function slowerStep(ladder, idx) { return Math.max(0, Math.min(idx, ladder.length - 1) - 1); }

/** Окно засчитывания, пока задержка микрофона не известна: оценка по высоте, время — мягко. */
export const WIDE_WINDOW_MS = 400;
/**
 * Мягкий ритм (папа: «главное — попасть в ноту, ритм — бонус»; выключается переключателем «Ритм построже», settings.rhythmStrict):
 * окно — до 0,45 доли (не больше 0,7 с, не меньше обычного), лишние звуки прощаются до 2·n нот.
 */
export const SOFT_WINDOW_SHARE = 0.45, SOFT_WINDOW_MAX_MS = 700, SOFT_EXTRA_FREE = 2, STRICT_EXTRA_FREE = 0.25;
/** Задержка микрофона, окно и прощаемые лишние звуки для judgeSong и живых меток. settings — прогресс, aec — mic.aecState() (или null). */
export function judgeTiming({ settings = {}, aec = null, msPerBeat = 0 } = {}) {
  const lat = resolveLatencyMs({ manualMs: settings.latencyMs, aecDelayMs: aec?.delayMs, aecConverged: aec?.converged, measuredMs: settings.measuredLatencyMs });
  const base = lat.known ? WINDOW_MS : WIDE_WINDOW_MS;
  if (settings.rhythmStrict === true) return { latencyMs: lat.ms, windowMs: base, known: lat.known, extraFree: STRICT_EXTRA_FREE };
  const soft = Math.min(SOFT_WINDOW_MAX_MS, Math.round(SOFT_WINDOW_SHARE * (msPerBeat > 0 ? msPerBeat : 0)));
  return { latencyMs: lat.ms, windowMs: Math.max(base, soft), known: lat.known, extraFree: SOFT_EXTRA_FREE };
}
/**
 * Бонус «В ритм!»: хотя бы 4 ноты в оценке и ≥ 80 % из них — верные и близко к доле (0,12 доли, от 90 до 180 мс).
 * verdict — judgePerform/judgeSong (results, errors); ноты вне оценки (null) не считаются.
 */
export function rhythmBonus(verdict, msPerBeat) {
  const tight = Math.min(180, Math.max(90, 0.12 * msPerBeat));
  let n = 0, on = 0;
  (verdict?.results ?? []).forEach((r, i) => {
    if (r == null) return;
    n++;
    if (r === 'hit' && Math.abs(verdict.errors[i]) <= tight) on++;
  });
  return n >= 4 && on / n >= 0.8;
}

/**
 * Итог прогона. Задержка известна — судим с ней. Неизвестна — меряем её по самому прогону (estimateLatency: верная высота, ≥ 5 нот),
 * окно остаётся широким; не набралось нот — latencyMs как есть. strict — выступление (judgePerform, countInBeats).
 * → {verdict, latencyMs, est}; est — замер (или null, когда задержка известна).
 */
export function judgePass(events, onsets, { strict = false, countInBeats = 0, msPerBeat, startMs, latencyMs = 0, windowMs = WINDOW_MS, known = true, extraFree = STRICT_EXTRA_FREE }) {
  const est = known ? null : estimateLatency(events, onsets, { startMs, msPerBeat });
  const lat = est?.ok ? est.ms : latencyMs;
  const judgeWith = (l) => {
    const o = { msPerBeat, startMs, windowMs, latencyMs: l, extraFreeShare: extraFree };
    return strict ? judgePerform(events, onsets, { ...o, countInBeats }) : judgeSong(events, onsets, o);
  };
  let verdict = judgeWith(lat), used = lat;
  // задержка неизвестна и взят замер: поторопившийся ребёнок мог «захлопнуть» замер на соседней ноте — судим ещё и с нулём, берём лучшее
  if (!known && lat !== 0) {
    const v0 = judgeWith(0);
    if (v0.accuracy > verdict.accuracy) { verdict = v0; used = 0; }
  }
  return { verdict, latencyMs: used, est };
}
/** Замеру можно верить и дальше в этом шаге (живые метки следующих прогонов): ≥ 8 нот и разброс (IQR) < 60 мс. */
export function trustLatency(est) { return Boolean(est?.ok) && est.n >= 8 && est.iqr < 60; }

/**
 * Короткий кусок петлёй: loops кругов подряд после одного отсчёта. Затакт (ноты внутри счёта) — только в первом круге.
 * tl — timeline(); → тот же формат {events, totalBeats, beatsPerBar, countInBeats}.
 */
export function loopTimeline(tl, loops) {
  if (!(loops > 1)) return tl;
  const body = tl.totalBeats - tl.countInBeats;
  const events = [...tl.events], rests = [...(tl.rests ?? [])];
  for (let k = 1; k < loops; k++) for (const e of tl.events) if (e.beat >= tl.countInBeats) events.push({ ...e, beat: e.beat + k * body });
  for (let k = 1; k < loops; k++) for (const r of tl.rests ?? []) if (r.beat >= tl.countInBeats) rests.push({ ...r, beat: r.beat + k * body });
  return { ...tl, events, rests, totalBeats: tl.countInBeats + body * loops };
}

/** Звуки выступления: метроном на каждую долю от счёта до конца (сильная доля — с акцентом), оркестра нет. demo («Смотри») — ещё щипок каждой ноты. */
export function perfItems({ tl, demo = false }) {
  const out = [];
  for (let b = 0; b < tl.totalBeats; b++) out.push({ beat: b, kind: 'click', midi: 0, dur: 0.1, gain: 0.2, accent: b % tl.beatsPerBar === 0 });
  if (demo) for (const e of tl.events) for (const m of e.midis) out.push({ beat: e.beat, kind: 'pluck', midi: m, dur: e.durBeats, gain: 0.3, accent: false });
  return out.sort((a, b) => a.beat - b.beat);
}

/**
 * Голосовой отсчёт по долям счёта: [{beat, line, label}]. line — реплика из common.countIn по id «C-count-N» (нет — null: только щелчки
 * и цифры), label — цифра на дорожке, та же, что звучит (в 2/4: 1, 2, 1, 2).
 */
export function countInSchedule(beatsPerBar, lines) {
  const byId = new Map(Object.values(lines ?? {}).filter((l) => l?.id).map((l) => [l.id, l]));
  return countIn(beatsPerBar).ids.map((id, beat) => ({ beat, line: byId.get(id) ?? null, label: id.slice(id.lastIndexOf('-') + 1) }));
}

/**
 * Оценка выступления: строгая (judgeSong strict), без затакта (ноты внутри счёта) и без атак раньше окна первой оцениваемой ноты
 * (щипки на счёт — не «лишние»). → verdict, где results/errors — по всем нотам дорожки (у затакта null), scored — сколько нот в оценке.
 */
export function judgePerform(events, onsets, { countInBeats, msPerBeat, startMs, latencyMs = 0, windowMs = WINDOW_MS, extraFreeShare = STRICT_EXTRA_FREE }) {
  const idx = [];
  events.forEach((e, i) => { if (e.beat >= countInBeats - 1e-9) idx.push(i); });
  const scored = idx.map((i) => events[i]);
  const from = scored.length ? startMs + scored[0].beat * msPerBeat + latencyMs - windowMs : Infinity;
  const v = judgeSong(scored, onsets.filter((o) => o.tMs >= from), { msPerBeat, startMs, latencyMs, windowMs, strict: true, extraFreeShare });
  const results = events.map(() => null), errors = events.map(() => null);
  idx.forEach((i, k) => { results[i] = v.results[k]; errors[i] = v.errors[k]; });
  return { ...v, results, errors, scored: scored.length };
}

/** Разбор выступления по нотам: вовремя / рано / поздно (по тому же окну) / не та струна / не слышу. Ноты вне оценки (null) не считаются. */
export function perfSummary(verdict, windowMs = WINDOW_MS) {
  const s = { ok: 0, early: 0, late: 0, wrong: 0, miss: 0 };
  verdict.results.forEach((r, i) => {
    if (r === 'hit') s[classifyTiming(verdict.errors[i], windowMs) ?? 'ok']++;
    else if (r === 'wrong') s.wrong++;
    else if (r === 'miss') s.miss++;
  });
  return s;
}
/** Строка под звёздами: «вовремя 8 · рано 1 · поздно 0 · не та струна 1» (+ « · не слышу N», если такие были). */
export function perfSummaryText(s) {
  return `вовремя ${s.ok} · рано ${s.early} · поздно ${s.late} · не та струна ${s.wrong}${s.miss ? ` · не слышу ${s.miss}` : ''}`;
}

/** Лучшее за шаг → {score, stars, tempo}: точность и звёзды — максимум, темп — самый быстрый из прогонов на ≥ 2★ (иначе null). */
export function stepBest(prev, { accuracy, stars, tempo }) {
  const passTempo = passesGate(stars, tempo) ? tempo : null;
  return {
    score: Math.max(prev?.score ?? -Infinity, accuracy),
    stars: Math.max(prev?.stars ?? 0, stars),
    tempo: passTempo != null && (prev?.tempo == null || passTempo > prev.tempo) ? passTempo : (prev?.tempo ?? null),
  };
}

/** Запись выступления идёт в альбом, только если выступление закончено, есть запись и звёзд 2–3. → 'save' | 'drop'. */
export function perfTakeAction({ aborted, stars, take }) {
  return !aborted && stars >= 2 && take ? 'save' : 'drop';
}
/**
 * Кладёт запись выступления в альбом (kind 'perf' со звёздами, уровнем и темпом). Ошибки не бросает:
 * → {id, seconds} | {error: 'quota' | 'fail'}.
 */
export async function saveTake(album, { take, title, lessonId, dateISO, stars, level, tempo }) {
  try {
    const id = await album.add({ blob: take.blob, title, lessonId, dateISO, seconds: take.seconds, kind: 'perf', stars, level, tempo });
    return { id, seconds: take.seconds };
  } catch (e) {
    console.warn('perf take', e);
    return { error: isQuotaError(e) ? 'quota' : 'fail' };
  }
}

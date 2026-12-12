// Голос Аккордия: mp3 из манифеста — через Web Audio в мастер-шину (её слышит подавитель эха в mic.js),
// иначе — speechSynthesis (браузер не отдаёт его в Web Audio; для него в шагах остаётся гейт «говорит»).
import { textHash } from '../core/hash.js';
import { getAudioContext, getMaster } from './context.js';

const CACHE_SIZE = 8; // столько расшифрованных фраз держим в памяти (LRU): каждая — до нескольких МБ PCM
const RESUME_WAIT_MS = 1500; // контекст не проснулся — говорим через speechSynthesis
const FETCH_TIMEOUT_MS = 4000; // mp3 не пришёл за это время (первый запуск, пока кэш ещё качается): говорим через speechSynthesis
const SAFETY_EXTRA_S = 1.5; // onended не пришёл — завершаем по длительности + запас
const ONSET_DB = -40; // порог «слово началось» для отсчёта по расписанию

/** Тишина в начале записи, с: до первого отсчёта громче thresholdDb (по всем каналам). Нет PCM или звука — 0. */
export function leadSilenceSec(buf, thresholdDb = ONSET_DB) {
  if (!buf || typeof buf.getChannelData !== 'function' || !(buf.sampleRate > 0)) return 0;
  const thr = 10 ** (thresholdDb / 20);
  let first = Infinity;
  for (let ch = 0; ch < (buf.numberOfChannels ?? 1); ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < Math.min(d.length, first); i++) if (Math.abs(d[i]) >= thr) { first = i; break; }
  }
  return Number.isFinite(first) ? first / buf.sampleRate : 0;
}

export function createVoice({ base = 'audio/voice/', manifestUrl = 'audio/voice/manifest.json', ctx = null, output = null, fetchTimeoutMs = FETCH_TIMEOUT_MS } = {}) {
  let manifest = {};
  let volume = 1;
  let current = null; // {src?, gain?, source, done(), clear?}
  const listeners = new Set();
  const cache = new Map(); // url → AudioBuffer (порядок = давность использования)
  const pinned = new Map(); // id → {buf, lead}: короткие слова для расписания (отсчёт), вне LRU
  const scheduled = new Set(); // запущенные по расписанию {src, g}: их обрывают stop() и cancelScheduled()

  const audioCtx = () => ctx ?? (globalThis.AudioContext || globalThis.webkitAudioContext ? getAudioContext() : null);
  const audioOut = (c) => output ?? getMaster(c);

  function emit(v) { listeners.forEach((fn) => { try { fn(v); } catch (e) { console.warn(e); } }); }

  async function load() {
    try {
      const r = await fetch(manifestUrl);
      manifest = r.ok ? await r.json() : {};
    } catch {
      manifest = {};
    }
  }

  function stopCurrent() {
    if (!current) return;
    const c = current;
    current = null;
    c.clear?.();
    try { c.src?.stop(); } catch { /* уже остановлен */ }
    try { globalThis.speechSynthesis?.cancel(); } catch { /* ignore */ }
    c.done();
  }
  function cancelScheduled() {
    for (const r of scheduled) {
      try { r.src.stop(); } catch { /* ещё не начался или уже кончился */ }
      try { r.g.disconnect(); } catch { /* ignore */ }
    }
    scheduled.clear();
  }
  /** Всё замолкает: текущая реплика и запланированный отсчёт (конец шага, уход с экрана). */
  function stop() { stopCurrent(); cancelScheduled(); }

  function pickRuVoice() {
    const vs = globalThis.speechSynthesis?.getVoices?.() || [];
    return vs.find((v) => /^ru/i.test(v.lang)) || null;
  }

  const inflight = new Map(); // url → Promise: say и prefetch не качают один файл дважды
  function decode(c, url) {
    if (cache.has(url)) { // попадание обновляет давность (prefetch ближайших реплик «подогревает» их в LRU)
      const b = cache.get(url);
      cache.delete(url);
      cache.set(url, b);
      return Promise.resolve(b);
    }
    let p = inflight.get(url);
    if (!p) {
      p = fetchDecode(c, url).finally(() => inflight.delete(url));
      inflight.set(url, p);
    }
    return p;
  }

  async function fetchDecode(c, url) {
    // таймаут на всю загрузку: зависший запрос не должен оставлять шаг с немым Аккордием
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timedOut = new Promise((_, rej) => { timer = setTimeout(() => { ac?.abort(); rej(new Error('voice timeout')); }, fetchTimeoutMs); });
    let data;
    try {
      data = await Promise.race([(async () => {
        const r = await fetch(url, ac ? { signal: ac.signal } : undefined);
        if (!r.ok) throw new Error(`voice ${r.status}`);
        return r.arrayBuffer();
      })(), timedOut]);
    } finally { clearTimeout(timer); }
    const buf = await new Promise((resolve, reject) => {
      const p = c.decodeAudioData(data, resolve, reject); // старый Safari — только колбэки
      if (p && p.then) p.then(resolve, reject);
    });
    cache.set(url, buf);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return buf;
  }

  async function wake(c) {
    if (c.state === 'running') return true;
    let t;
    const timeout = new Promise((r) => { t = setTimeout(() => r(false), RESUME_WAIT_MS); });
    const ok = await Promise.race([c.resume().then(() => true, () => false), timeout]);
    clearTimeout(t);
    return ok && c.state === 'running';
  }

  /** true — фраза доиграла (или её остановили), false — mp3 не сыграть, нужен speechSynthesis. */
  async function playMp3(url, entry) {
    const c = audioCtx();
    if (!c) return false;
    try {
      const buf = await decode(c, url);
      if (current !== entry) return true;
      if (!(await wake(c)) || current !== entry) return current !== entry;
      const src = c.createBufferSource();
      src.buffer = buf;
      const g = c.createGain();
      g.gain.value = volume;
      src.connect(g);
      g.connect(audioOut(c));
      entry.src = src;
      entry.gain = g;
      entry.source = 'mp3';
      return await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(true), (buf.duration + SAFETY_EXTRA_S) * 1000);
        const prevClear = entry.clear;
        entry.clear = () => { clearTimeout(timer); prevClear?.(); };
        src.onended = () => { clearTimeout(timer); try { g.disconnect(); } catch { /* ignore */ } resolve(true); };
        src.start();
      });
    } catch (e) {
      console.warn('voice mp3 failed', e);
      return false;
    }
  }

  function speak(text, entry) {
    return new Promise((resolve) => {
      const synth = globalThis.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') { resolve(); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ru-RU';
      u.rate = 0.95;
      u.volume = volume;
      const v = pickRuVoice();
      if (v) u.voice = v;
      entry.source = 'speech';
      // Android Chrome иногда не присылает onend: не виснем навсегда
      const limit = Math.min(25000, Math.max(4000, 120 * text.length));
      if (volume === 0) { // тихий режим: движок мог бы не послушаться громкости, поэтому не говорим вовсе, а выдерживаем примерную длительность
        const t = setTimeout(() => resolve(), Math.min(limit, Math.max(600, 70 * text.length)));
        entry.clear = () => clearTimeout(t);
        return;
      }
      const timer = setTimeout(() => resolve(), limit);
      const end = () => { clearTimeout(timer); resolve(); };
      entry.clear = () => clearTimeout(timer);
      u.onend = end;
      u.onerror = end;
      try { synth.speak(u); } catch (e) { console.warn(e); end(); }
    });
  }

  async function say(line) {
    stopCurrent(); // запланированный отсчёт не трогаем: он звучит на своих долях
    const text = line.tts ?? line.text;
    let finish;
    const finished = new Promise((r) => { finish = r; });
    const entry = { src: null, gain: null, source: null, done: () => { entry.source = null; emit(false); finish(); } };
    current = entry;
    emit(true);
    try {
      const hash = await textHash(text);
      if (current !== entry) return finished;
      let played = false;
      if (line.id && manifest[line.id] === hash) {
        played = await Promise.race([playMp3(base + line.id + '.mp3', entry), finished.then(() => true)]);
      }
      if (current === entry && !played) await Promise.race([speak(text, entry), finished]);
    } catch (e) {
      console.warn('voice say failed', e);
    }
    if (current === entry) { current = null; entry.done(); }
    return finished;
  }

  /** Заранее скачать и расшифровать озвучку ближайших реплик урока (первые сеансы, пока кэш ещё догружается). До 3 штук, ошибки молча. */
  async function prefetch(lines) {
    const c = audioCtx();
    if (!c) return;
    for (const line of (lines ?? []).filter((l) => l?.id).slice(0, 3)) {
      try {
        const hash = await textHash(line.tts ?? line.text);
        if (manifest[line.id] === hash) await decode(c, base + line.id + '.mp3');
      } catch { /* без озвучки не страшно: say() сам решит */ }
    }
  }

  /**
   * Заранее расшифровать короткие слова (отсчёт «Раз, Два…») для scheduleAt. Только реплики с озвучкой из манифеста.
   * → сколько слов готово. Ошибки молча: без озвучки отсчёт идёт щелчками и цифрами.
   */
  async function preload(lines) {
    const c = audioCtx();
    if (!c) return 0;
    let ready = 0;
    for (const line of lines ?? []) {
      if (!line?.id) continue;
      if (pinned.has(line.id)) { ready++; continue; }
      try {
        const hash = await textHash(line.tts ?? line.text);
        if (manifest[line.id] !== hash) continue;
        const buf = await decode(c, base + line.id + '.mp3');
        pinned.set(line.id, { buf, lead: leadSilenceSec(buf) });
        ready++;
      } catch (e) { console.warn('voice preload failed', line.id, e); }
    }
    return ready;
  }

  /**
   * Поставить слово на время `when` (часы AudioContext) так, чтобы на `when` пришёлся его первый звук, а не тишина mp3.
   * Через ту же мастер-шину, что и реплики (опора AEC). Доля ближе, чем тишина слова, — начинаем сейчас, пропустив часть тишины.
   * → true, если слово поставлено; false — не загружено (preload), нет озвучки или громкость 0 (?silent=1).
   */
  function scheduleAt(line, when) {
    const c = audioCtx();
    const p = line?.id ? pinned.get(line.id) : null;
    if (!c || !p || volume === 0 || !Number.isFinite(when)) return false;
    let t = when - p.lead, offset = 0;
    const now = c.currentTime ?? 0;
    if (t < now) { offset = now - t; t = now; }
    if (offset >= (p.buf.duration ?? Infinity)) return false;
    try {
      const src = c.createBufferSource();
      src.buffer = p.buf;
      const g = c.createGain();
      g.gain.value = volume;
      src.connect(g);
      g.connect(audioOut(c));
      const rec = { src, g };
      scheduled.add(rec);
      src.onended = () => { scheduled.delete(rec); try { g.disconnect(); } catch { /* ignore */ } };
      src.start(t, offset);
      return true;
    } catch (e) {
      console.warn('voice scheduleAt failed', e);
      return false;
    }
  }

  return {
    load,
    say,
    prefetch,
    preload,
    scheduleAt,
    cancelScheduled,
    stop,
    onSpeaking(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    setVolume(v) {
      volume = Math.min(1, Math.max(0, v));
      if (current?.gain) current.gain.gain.value = volume;
      for (const r of scheduled) r.g.gain.value = volume;
    },
    /** Что звучит сейчас: 'mp3' (идёт через мастер-шину — его гасит AEC), 'speech' (мимо шины) или null. */
    get source() { return current?.source ?? null; },
  };
}

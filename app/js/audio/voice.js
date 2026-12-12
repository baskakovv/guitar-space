import { textHash } from '../core/hash.js';

export function createVoice({ base = 'audio/voice/', manifestUrl = 'audio/voice/manifest.json' } = {}) {
  let manifest = {};
  let volume = 1;
  let current = null; // {audio?, done()}
  const listeners = new Set();

  function emit(v) { listeners.forEach((fn) => { try { fn(v); } catch (e) { console.warn(e); } }); }

  async function load() {
    try {
      const r = await fetch(manifestUrl);
      manifest = r.ok ? await r.json() : {};
    } catch {
      manifest = {};
    }
  }

  function stop() {
    if (!current) return;
    const c = current;
    current = null;
    c.clear?.();
    try { c.audio?.pause(); } catch { /* ignore */ }
    try { globalThis.speechSynthesis?.cancel(); } catch { /* ignore */ }
    c.done();
  }

  function pickRuVoice() {
    const vs = globalThis.speechSynthesis?.getVoices?.() || [];
    return vs.find((v) => /^ru/i.test(v.lang)) || null;
  }

  function playMp3(url, entry) {
    return new Promise((resolve) => {
      const audio = new Audio(url);
      audio.volume = volume;
      entry.audio = audio;
      audio.onended = () => resolve(true);
      audio.onerror = () => resolve(false);
      const p = audio.play();
      if (p && p.catch) p.catch((e) => { console.warn('voice play blocked', e); resolve(false); });
    });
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
      // Android Chrome иногда не присылает onend: не виснем навсегда
      const limit = Math.min(25000, Math.max(4000, 120 * text.length));
      const timer = setTimeout(() => resolve(), limit);
      const end = () => { clearTimeout(timer); resolve(); };
      entry.clear = () => clearTimeout(timer);
      u.onend = end;
      u.onerror = end;
      try { synth.speak(u); } catch (e) { console.warn(e); end(); }
    });
  }

  async function say(line) {
    stop();
    const text = line.tts ?? line.text;
    let finish;
    const finished = new Promise((r) => { finish = r; });
    const entry = { audio: null, done: () => { emit(false); finish(); } };
    current = entry;
    emit(true);
    try {
      const hash = await textHash(text);
      if (current !== entry) return finished;
      let played = false;
      if (line.id && manifest[line.id] === hash) {
        played = await Promise.race([playMp3(base + line.id + '.mp3', entry), finished]);
      }
      if (current === entry && !played) await Promise.race([speak(text, entry), finished]);
    } catch (e) {
      console.warn('voice say failed', e);
    }
    if (current === entry) { current = null; entry.done(); }
    return finished;
  }

  return {
    load,
    say,
    stop,
    onSpeaking(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    setVolume(v) {
      volume = Math.min(1, Math.max(0, v));
      if (current?.audio) current.audio.volume = volume;
    },
  };
}

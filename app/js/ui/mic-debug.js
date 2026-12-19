// Диагностика микрофона для папы: ссылка с ?mic=1 показывает поверх игры живую панель — состояние микрофона и звука,
// громкость с гитары и распознанную ноту. Нужна, чтобы по скриншоту с планшета понять, почему игра «не слышит».
import { channelVerdict, trackLine } from '../core/audio-input.js';

const NAMES = ['до', 'до♯', 'ре', 'ре♯', 'ми', 'фа', 'фа♯', 'соль', 'соль♯', 'ля', 'ля♯', 'си'];

export function installMicDebug(app) {
  let on = false;
  try { on = new URLSearchParams(location.search).get('mic') === '1'; } catch { /* ignore */ }
  if (!on) return;
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;background:rgba(0,0,0,.82);color:#fff;'
    + 'font:600 15px/1.35 system-ui,sans-serif;padding:10px 12px;border-radius:12px;max-width:460px;pointer-events:auto';
  document.body.append(box);
  let rms = 0, peak = 0, quiet = null, note = null, notes = 0, onsets = 0, probe = '';
  const last = []; // последние щипки: нота (или «·» — без высоты)
  const subs = [];
  const sub = () => {
    if (subs.length || !app.mic?.on) return;
    subs.push(app.mic.on('level', (e) => { rms = e.rms; peak = Math.max(peak * 0.97, e.rms); if (e.rms > 0) quiet = quiet === null ? e.rms : Math.min(e.rms, quiet * 1.002); }));
    subs.push(app.mic.on('note', (e) => { note = e; notes++; }));
    subs.push(app.mic.on('onset', (e) => { onsets++; last.push(e.freq ? noteName(Math.round(69 + 12 * Math.log2(e.freq / 440))) : '·'); if (last.length > 10) last.shift(); }));
  };
  const btn = document.createElement('button');
  btn.textContent = 'Проверить вход: левый и правый канал (10 с)';
  btn.style.cssText = 'margin-top:8px;min-height:44px;padding:6px 12px;border-radius:10px;font:600 15px system-ui';
  // проба: тот же вход, что у Аккордия, но стерео — 10 с пиковые уровни каналов по отдельности (гитара только в одном?)
  let probing = false;
  btn.onclick = async () => {
    if (probing) return;
    probing = true;
    probe = 'дёргайте струны…';
    let s = null;
    try {
      const ctx = app.audio?.ctx;
      const id = app.progress?.get?.().settings?.inputId ?? null;
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
      s = await navigator.mediaDevices.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio });
      const t = s.getAudioTracks()[0];
      const n = Math.min(2, t?.getSettings?.().channelCount || 1);
      const src = ctx.createMediaStreamSource(s), split = ctx.createChannelSplitter(2);
      src.connect(split);
      const an = Array.from({ length: n }, (_, i) => { const a = ctx.createAnalyser(); a.fftSize = 2048; split.connect(a, i); return a; });
      const buf = new Float32Array(2048), peaks = an.map(() => 0);
      for (let k = 0; k < 100; k++) {
        await new Promise((r) => setTimeout(r, 100));
        an.forEach((a, i) => { a.getFloatTimeDomainData(buf); let e = 0; for (const v of buf) e += v * v; peaks[i] = Math.max(peaks[i], Math.sqrt(e / buf.length)); });
        const lv = peaks.map((p, i) => `${n > 1 ? (i ? 'правый' : 'левый') : 'моно'} ${p.toFixed(4)}`).join(' · ');
        probe = `${k < 99 ? '' : 'готово: '}${trackLine(t)} · ${lv} · ${channelVerdict(peaks)}`;
      }
      src.disconnect(); split.disconnect();
    } catch (e) { probe = `ошибка: ${e?.name || ''} ${e?.message || e}`; }
    finally { s?.getTracks().forEach((x) => x.stop()); probing = false; }
  };
  // входы планшета и сколько раз они менялись (карту подключили/выдернули при открытой игре)
  let inputs = '?', changes = 0, clock = null, clockAt = 0, ticking = '?';
  const md = globalThis.navigator?.mediaDevices;
  const listInputs = async () => {
    try { inputs = (await md.enumerateDevices()).filter((d) => d.kind === 'audioinput').map((d) => d.label || d.deviceId.slice(0, 6)).join(', ') || 'нет'; } catch { inputs = 'не узнать'; }
  };
  md?.addEventListener?.('devicechange', () => { changes++; listInputs(); });
  listInputs();
  setInterval(listInputs, 3000);
  const text = document.createElement('div');
  box.append(text, btn);
  const noteName = (midi) => `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
  const num = (v, unit) => (Number.isFinite(v) ? `${Math.round(v)} ${unit}` : '—');
  const echoLine = (a) => (!a?.active ? 'выкл (наушники, кабель или нет поддержки)'
    : `${a.converged ? 'настроился' : 'настраивается'}${a.fallback ? ', слушаю напрямую' : ''} · задержка ${num(a.delayMs, 'мс')} · подавлено ${num(a.erleDb, 'дБ')}`);
  const fmtNote = (e) => {
    if (!e) return '—';
    const midi = Number.isFinite(e.midi) ? e.midi : null;
    const name = midi != null ? noteName(midi) : (e.name ?? '?');
    return `${name} ${e.freq ? Math.round(e.freq) + ' Гц' : ''} ясность ${e.clarity?.toFixed?.(2) ?? '?'}`;
  };
  setInterval(() => {
    sub();
    const m = app.mic ?? {}, ctx = app.audio?.ctx;
    const nowT = performance.now();
    if (nowT - clockAt >= 1000) { // часы звука: стоят — Web Audio не обрабатывает ни звук, ни микрофон
      const ct = ctx?.currentTime;
      ticking = clock === null ? '?' : ct > clock ? 'идут' : 'СТОЯТ';
      clock = ct; clockAt = nowT;
    }
    const bars = Math.min(30, Math.round(Math.sqrt(peak) * 60));
    text.innerHTML = '';
    const lines = [
      `Микрофон: ${m.state ?? '?'}${m.muted ? ' (заглушён)' : ''} · ${m.input ?? '?'}`,
      `Вход Аккордия: ${trackLine(m.stream?.getAudioTracks?.()[0] ?? null)}`,
      `Входы планшета: ${inputs} · смен: ${changes}`,
      `Эхо: ${echoLine(m.aec)}`,
      `Звук: ${ctx?.state ?? '?'} · ${ctx?.sampleRate ?? '?'} Гц · часы ${ticking}${app.akkordiy?.talking ? ' · Аккордий говорит (тюнер ждёт)' : ''}`,
      `Громкость: ${'█'.repeat(bars)}${'·'.repeat(30 - bars)} ${rms.toFixed(4)} · тишина ${quiet === null ? '?' : quiet.toFixed(4)}`,
      `Щипки: ${last.join(' ') || '—'}`,
      `Тянется: ${fmtNote(note)} · нот ${notes} · щипков ${onsets}`,
      probe ? `Проверка: ${probe}` : '',
    ];
    for (const l of lines) if (l) { const d = document.createElement('div'); d.textContent = l; text.append(d); }
  }, 200);
}

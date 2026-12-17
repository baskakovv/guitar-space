// Диагностика микрофона для папы: ссылка с ?mic=1 показывает поверх игры живую панель — состояние микрофона и звука,
// громкость с гитары и распознанную ноту. Нужна, чтобы по скриншоту с планшета понять, почему игра «не слышит».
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
  btn.textContent = 'Проверить доступ к микрофону';
  btn.style.cssText = 'margin-top:8px;min-height:44px;padding:6px 12px;border-radius:10px;font:600 15px system-ui';
  btn.onclick = async () => {
    probe = '…';
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const t = s.getAudioTracks()[0];
      const st = t?.getSettings?.() ?? {};
      probe = `доступ есть: ${t?.label || 'микрофон'} ${st.sampleRate ? st.sampleRate + ' Гц' : ''}`;
      s.getTracks().forEach((x) => x.stop());
    } catch (e) { probe = `ошибка: ${e?.name || ''} ${e?.message || e}`; }
  };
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
    const bars = Math.min(30, Math.round(Math.sqrt(peak) * 60));
    text.innerHTML = '';
    const lines = [
      `Микрофон: ${m.state ?? '?'}${m.muted ? ' (заглушён)' : ''} · ${m.input ?? '?'}`,
      `Эхо: ${echoLine(m.aec)}`,
      `Звук: ${ctx?.state ?? '?'} · ${ctx?.sampleRate ?? '?'} Гц`,
      `Громкость: ${'█'.repeat(bars)}${'·'.repeat(30 - bars)} ${rms.toFixed(4)} · тишина ${quiet === null ? '?' : quiet.toFixed(4)}`,
      `Щипки: ${last.join(' ') || '—'}`,
      `Тянется: ${fmtNote(note)} · нот ${notes} · щипков ${onsets}`,
      probe ? `Проверка: ${probe}` : '',
    ];
    for (const l of lines) if (l) { const d = document.createElement('div'); d.textContent = l; text.append(d); }
  }, 200);
}

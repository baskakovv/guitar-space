// Кнопка «🎤 Включить микрофон»: повторно просит доступ (после отказа, закрытого окна разрешения или занятого микрофона)
// и простыми словами говорит папе, что мешает. micEnableButton(app, {onOk}) → элемент (кнопка + строка-подсказка).

/** Причина, почему микрофон не включился, — для папы, без технических слов. */
export function micProblemText(mic) {
  const err = String(mic?.error ?? '');
  if (mic?.state === 'denied' || err === 'NotAllowedError' || err === 'SecurityError') {
    return 'Нет разрешения. В Chrome: ⋮ → Настройки → Настройки сайтов → Микрофон → разрешите этот сайт. Потом нажмите кнопку ещё раз.';
  }
  if (err === 'NotReadableError' || err === 'AbortError') return 'Микрофон занят другим приложением. Закройте его (например, другой тюнер) и нажмите ещё раз.';
  if (err === 'NotFoundError' || err === 'OverconstrainedError') return 'Планшет не нашёл микрофон. Проверьте, не подключены ли наушники без микрофона.';
  if (mic?.state === 'unavailable') return `Микрофон не включился${err ? ` (${err})` : ''}. Закройте игру и откройте снова.`;
  return '';
}

export function micEnableButton(app, { onOk, label = '🎤 Включить микрофон' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'mic-enable';
  const btn = document.createElement('button');
  btn.className = 'btn btn-teal mic-enable-btn';
  btn.style.minHeight = '72px';
  btn.textContent = label;
  const note = document.createElement('div');
  note.className = 'mic-enable-note';
  note.style.cssText = 'margin-top:6px;font-size:16px;line-height:1.3;max-width:420px';
  const show = () => { note.textContent = app.mic?.state === 'ok' ? 'Микрофон включён ✓' : micProblemText(app.mic); };
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    note.textContent = 'Включаю…';
    try { await app.mic?.start?.(); } catch { /* причина — в mic.state / mic.error */ }
    btn.disabled = false;
    show();
    if (app.mic?.state === 'ok') { btn.hidden = true; onOk?.(); }
  });
  if (app.mic?.state === 'denied' || app.mic?.state === 'unavailable') show();
  wrap.append(btn, note);
  return wrap;
}

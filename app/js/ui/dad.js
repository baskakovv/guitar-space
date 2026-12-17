// Папина панель: вход через умножение, настройки, сохранение/загрузка прогресса.
import { SESSION_MIN } from '../core/session.js';
import { micEnableButton } from './mic-enable.js';
import { h, registerScreen, showScreen } from './screens.js';
import { nextLesson, parse, serialize } from '../store/progress.js';
import { hotkeys } from './hotkeys.js';
import { updateNow, hardRefresh } from '../core/sw-register.js';
import { storageText } from '../store/persist.js';
import { inputChoices, inputStatus } from '../core/audio-input.js';

const QUESTIONS = [[7, 8], [6, 9], [8, 7]];

/** Папин замок (умножение). `onBack` — кнопка «Назад»; по умолчанию ведёт домой. */
export function dadGate(el, app, onPass, onBack = () => showScreen('home')) {
  const [a, b] = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];
  const answer = String(a * b);
  let typed = '';
  const display = h('div', { class: 'gate-display' }, '?');
  const panel = h('div', { class: 'panel gate' });
  const refresh = () => { display.textContent = typed || '?'; };
  const press = (d) => { if (typed.length < 3) { typed += d; refresh(); } };
  const check = () => {
    if (typed === answer) { onPass(); return; }
    typed = '';
    refresh();
    panel.classList.remove('shake');
    void panel.offsetWidth;
    panel.classList.add('shake');
  };
  const key = (label, fn, cls = '') => h('button', { class: `key ${cls}`, onclick: fn }, label);
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => key(String(n), () => press(String(n))));
  keys.push(
    key('⌫', () => { typed = typed.slice(0, -1); refresh(); }, 'key-aux'),
    key('0', () => press('0')),
    key('✓', check, 'key-ok'),
  );
  panel.append(
    h('div', { class: 'gate-q' }, `${a} × ${b} =`),
    display,
    h('div', { class: 'keypad' }, keys),
    h('button', { class: 'btn btn-ghost', onclick: () => onBack() }, '◀ Назад'),
  );
  el.append(h('div', { class: 'center-wrap' }, h('div', { class: 'gate-title' }, 'Только для взрослых'), panel));
}

/** Окно «Точно?»: вопрос, кнопка-подтверждение и «Отмена». */
export function confirmDialog(el, question, yes, onYes) {
  const close = () => back.remove();
  const back = h('div', { class: 'modal-back' },
    h('div', { class: 'panel modal' },
      h('div', { class: 'gate-title' }, question),
      h('div', { class: 'row2' },
        h('button', { class: 'btn btn-gold', onclick: () => { close(); onYes(); } }, yes),
        h('button', { class: 'btn btn-ghost', onclick: close }, 'Отмена'))));
  el.append(back);
}

/** Скачать текст файлом (JSON). */
export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function stepper(label, get, set, { min, max, step, fmt }) {
  const val = h('div', { class: 'stepper-val' }, fmt(get()));
  const bump = (d) => { const v = Math.min(max, Math.max(min, get() + d)); set(v); val.textContent = fmt(v); };
  return h('div', { class: 'setting' },
    h('div', { class: 'setting-label' }, label),
    h('div', { class: 'stepper' },
      h('button', { class: 'btn btn-teal round', 'aria-label': 'Меньше', onclick: () => bump(-step) }, '−'),
      val,
      h('button', { class: 'btn btn-teal round', 'aria-label': 'Больше', onclick: () => bump(step) }, '+')));
}

function panelScreen(el, app, note = '') {
  const get = () => app.progress.get();
  const setSetting = (patch) => app.progress.update((s) => ({ ...s, settings: { ...s.settings, ...patch } }));

  // «Открыть все уроки»
  const sw = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(get().settings.unlockAll) });
  const lbl = h('span', { class: 'switch-text' });
  const paintSwitch = () => {
    const on = get().settings.unlockAll;
    sw.setAttribute('aria-checked', String(on));
    sw.classList.toggle('on', on);
    lbl.textContent = 'Открыть все уроки';
  };
  sw.addEventListener('click', () => { setSetting({ unlockAll: !get().settings.unlockAll }); paintSwitch(); });
  paintSwitch();

  // «Всё помедленнее»: стартовые темпы песен, «Вместе», эха и пульса ×0,8 (к ближайшей ступени)
  const slowSw = h('button', { class: 'switch', role: 'switch', 'aria-checked': 'false', 'aria-label': 'Всё помедленнее' });
  const paintSlow = () => {
    const on = get().settings.tempoFactor === 0.8;
    slowSw.setAttribute('aria-checked', String(on));
    slowSw.classList.toggle('on', on);
  };
  slowSw.addEventListener('click', () => { setSetting({ tempoFactor: get().settings.tempoFactor === 0.8 ? 1 : 0.8 }); paintSlow(); });
  paintSlow();

  // «Подсказка пальцев» (полоска p i m a в упражнениях) и «Нажми — объясню» (термины и шаги карточки нажимаются)
  const mkSwitch = (key, label, dflt = true) => {
    const b = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(dflt), 'aria-label': label });
    const paint = () => { const on = dflt ? get().settings[key] !== false : get().settings[key] === true; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); };
    b.addEventListener('click', () => { setSetting({ [key]: !(dflt ? get().settings[key] !== false : get().settings[key] === true) }); paint(); });
    paint();
    return h('div', { class: 'switch-row' }, b, h('span', { class: 'switch-text' }, label));
  };
  const legendRow = mkSwitch('fingerLegend', 'Подсказка пальцев');
  const explainRow = mkSwitch('explainTaps', 'Нажми — объясню');
  const orchRow = mkSwitch('orchestraSolo', 'Оркестр в режиме «Сам»', false);
  const rhythmRow = mkSwitch('rhythmStrict', 'Ритм построже', false); // выключено: главное — нота, окно по времени широкое

  // сколько длится занятие: потом Аккордий предложит отдохнуть (на границе частей урока)
  const sessBtns = SESSION_MIN.map((m) => h('button', { class: 'btn btn-teal sess-btn', 'aria-pressed': 'false', onclick: () => { setSetting({ sessionMin: m }); paintSess(); } }, `${m} мин`));
  const paintSess = () => sessBtns.forEach((b, i) => { const on = get().settings.sessionMin === SESSION_MIN[i]; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('btn-gold', on); b.classList.toggle('btn-teal', !on); });
  paintSess();

  // подсказка к следующему уроку
  const hint = h('p', { class: 'hint' }, 'Загружаю…');
  const next = nextLesson(get(), app.content.planets.order);
  if (!next) hint.textContent = 'Все уроки пройдены.';
  else {
    app.content.lesson(next).then(
      (l) => { hint.textContent = l.dad || 'Для этого урока подсказки нет.'; },
      () => { hint.textContent = `Урок ${next} ещё строится.`; },
    );
  }

  // файл прогресса
  const msg = h('div', { class: 'msg', role: 'status' });
  const say = (t, bad = false) => { msg.textContent = t; msg.classList.toggle('bad', bad); };
  if (note) say(note);
  const versionLine = h('p', { class: 'hint version-line' }, 'Версия: —');
  versionText().then((v) => { versionLine.textContent = `Версия: ${v}`; });
  const updRow = updateRow(el, versionLine);
  const storageLine = h('p', { class: 'hint', role: 'status' }, 'Хранилище: проверяю…');
  storageText().then((s) => { storageLine.textContent = s; });
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    fileInput.value = '';
    let parsed;
    try { parsed = parse(await f.text()); } catch (e) { say(e.message || 'Не получилось прочитать файл', true); return; }
    confirmDialog(el, 'Заменить текущий прогресс прогрессом из файла?', 'Заменить', () => {
      app.progress.update(() => parsed);
      app.applyVolume();
      showScreen('dad', { pass: true, loaded: true }); // перерисовать панель с новыми данными
    });
  });

  const lat = stepper('Задержка микрофона', () => get().settings.latencyMs, (v) => setSetting({ latencyMs: v }),
    { min: 0, max: 300, step: 10, fmt: (v) => `${v} мс` });
  const vol = stepper('Громкость голоса', () => Math.round(get().settings.voiceVolume * 100), (v) => {
    setSetting({ voiceVolume: v / 100 });
    app.applyVolume();
    app.voice.say(app.content.common.home[0]); // короткая реплика для проверки громкости
  }, { min: 0, max: 100, step: 10, fmt: (v) => `${v}%` });
  const music = stepper('Громкость музыки', () => Math.round((get().settings.musicVolume ?? 1) * 100), (v) => {
    setSetting({ musicVolume: v / 100 });
    app.applyVolume();
    const a = app.audio; const t = a.ctx.currentTime + 0.05; // проба: три струны и щелчок метронома
    [55, 59, 64].forEach((m, i) => a.synth.pluck(m, t + i * 0.18, { dur: 0.8 })); a.synth.click(t + 0.7, true);
  }, { min: 0, max: 100, step: 10, fmt: (v) => `${v}%` });

  el.append(
    h('div', { class: 'topbar' },
      h('button', { class: 'btn btn-ghost', onclick: () => showScreen('home') }, '◀ Домой'),
      h('h1', { class: 'screen-title' }, 'Папина панель')),
    updRow,
    h('div', { class: 'dad-grid' },
      h('div', { class: 'panel dad-card' },
        h('div', { class: 'panel-title' }, 'Уроки'),
        h('div', { class: 'switch-row' }, sw, lbl),
        h('div', { class: 'panel-title' }, 'Занятие длится'),
        h('div', { class: 'switch-row sess-row' }, sessBtns),
        h('p', { class: 'hint' }, 'Потом Аккордий предложит отдохнуть. Фёдор может выбрать «Ещё немного», а урок продолжится с того же места.'),
        h('div', { class: 'panel-title' }, 'Для папы: следующий урок'),
        hint),
      h('div', { class: 'panel dad-card' },
        h('div', { class: 'panel-title' }, 'Прогресс'),
        h('button', {
          class: 'btn btn-gold',
          onclick: () => { download(`akkordiy-progress-${app.today()}.json`, serialize(get())); say('Файл сохранён ✓'); },
        }, '💾 Сохранить в файл'),
        h('button', { class: 'btn btn-teal', onclick: () => fileInput.click() }, '📂 Загрузить из файла'),
        fileInput, msg, storageLine),
      h('div', { class: 'panel dad-card' },
        h('div', { class: 'panel-title' }, 'Песенник'),
        h('p', { class: 'hint' }, 'Песни из файлов Guitar Pro и MIDI: Аккордий сам упростит их для Фёдора. Файл можно прислать сюда через «Поделиться → Аккордий».'),
        h('button', { class: 'btn btn-gold', onclick: () => showScreen('songbook', { pass: true }) }, '🎼 Песенник')),
      h('div', { class: 'panel dad-card' },
        h('div', { class: 'panel-title' }, 'Звук'),
        h('div', { class: 'hint' }, app.mic?.state === 'ok' ? '🎤 Микрофон включён ✓' : '🎤 Микрофон выключен'),
        app.mic?.state === 'ok' ? null : micEnableButton(app),
        inputRow(app, get, setSetting),
        vol, music, lat,
        app.aecOn === false ? null : h('button', { class: 'btn btn-teal sound-check-btn', style: 'min-height:72px', onclick: () => showScreen('soundcheck') }, '🔊 Проверка звука'),
        h('div', { class: 'panel-title' }, 'Темп'),
        h('div', { class: 'switch-row' }, slowSw, h('span', { class: 'switch-text' }, 'Всё помедленнее')),
        h('p', { class: 'hint' }, 'Стартовый темп песен и упражнений станет примерно на пятую часть медленнее. Кнопками 🐢 и 🐇 Фёдор всё равно может менять темп сам.'),
        h('div', { class: 'panel-title' }, 'Подсказки'),
        legendRow, explainRow, orchRow, rhythmRow,
        h('p', { class: 'hint' }, 'Полоска «p i m a» с цветами пальцев в упражнениях. «Нажми — объясню»: слова с пунктиром и шаги карточки можно нажать, Аккордий объяснит и покажет.'),
        h('div', { class: 'panel-title' }, 'Клавиши и педаль'),
        h('p', { class: 'hint' }, 'Пробел или PageDown (педаль) — «Играть/Стоп»; R или PageUp — «Ещё раз»; Enter — «Дальше»; ← → — темп; L, W, S, M — режимы и метроном; Esc никогда не выходит из урока.'),
        h('button', { class: 'btn btn-teal', onclick: () => hotkeys.toggleHelp() }, '⌨ Показать клавиши'))),
  );
}

const UPD_TEXT = {
  latest: 'У вас последняя версия ✓',
  applying: 'Новая версия скачана — перезапускаю…',
  failed: 'Обновление не скачалось. Нажмите «Обновить начисто».',
  timeout: 'Обновление скачивается слишком долго. Нажмите «Обновить начисто».',
  offline: 'Нет связи с сайтом. Проверьте Wi-Fi и нажмите ещё раз.',
  nosw: 'Обновления работают только в приложении с сайта.',
};

/** «🔄 Проверить обновление»: не ждать жёлтую плашку на главном. Не вышло — «🧹 Обновить начисто» (кэш заново, прогресс цел). */
function updateRow(el, versionLine) {
  const msg = h('span', { class: 'hint upd-msg', role: 'status' }, '');
  const hard = h('button', {
    class: 'btn btn-ghost', hidden: true,
    onclick: () => confirmDialog(el, 'Скачать приложение заново? Нужен Wi-Fi, около 60 МБ. Прогресс и записи Фёдора останутся.', 'Скачать заново', () => {
      msg.textContent = 'Скачиваю заново…';
      hardRefresh().catch((e) => { msg.textContent = `Не получилось: ${e?.message ?? e}`; });
    }),
  }, '🧹 Обновить начисто');
  const btn = h('button', {
    class: 'btn btn-teal',
    onclick: async () => {
      btn.disabled = true; hard.hidden = true;
      msg.textContent = 'Проверяю…';
      const slow = setTimeout(() => { msg.textContent = 'Скачиваю новую версию… это может занять минуту.'; }, 2500);
      let r;
      try { r = await updateNow(); } catch { r = 'failed'; }
      clearTimeout(slow);
      msg.textContent = UPD_TEXT[r] ?? UPD_TEXT.failed;
      btn.disabled = r === 'applying';
      hard.hidden = !(r === 'failed' || r === 'timeout' || r === 'nosw');
    },
  }, '🔄 Проверить обновление');
  return h('div', { class: 'panel upd-row' }, btn, hard, msg, versionLine);
}

/** Версия сборки: суффикс имени кеша `akkordiy-*` (его ставит sw.js), иначе «—». */
export async function versionText(keys = () => globalThis.caches?.keys?.()) {
  try {
    const names = (await keys()) ?? [];
    const k = names.filter((n) => /^akkordiy-/.test(n)).sort().pop();
    return k ? k.slice('akkordiy-'.length) : '—';
  } catch { return '—'; }
}

/** Вход звука: микрофон планшета или звуковая карта (JOYO MOMIX и т. п.). Смена входа применяется перезапуском. */
function inputRow(app, get, setSetting) {
  const status = h('div', { class: 'hint' }, inputStatus(app.mic?.input ?? null, get().settings.inputLabel));
  const list = h('div', { class: 'input-list' });
  const note = h('div', { class: 'hint', role: 'status' });
  async function open() {
    let devices = [];
    try { devices = await globalThis.navigator?.mediaDevices?.enumerateDevices?.() ?? []; } catch (e) { console.warn('enumerateDevices', e); }
    const cur = get().settings.inputId;
    list.replaceChildren(...inputChoices(devices, cur).map((c) => h('button', {
      class: `btn ${c.on ? 'btn-gold' : 'btn-ghost'}`,
      onclick: () => {
        if (c.id === get().settings.inputId) { list.replaceChildren(); return; }
        setSetting({ inputId: c.id, inputLabel: c.id ? c.label.replace(/^🎸 /, '') : null });
        list.replaceChildren();
        note.replaceChildren('Применится после перезапуска. ',
          h('button', { class: 'btn btn-teal', onclick: () => location.reload() }, '🔄 Перезапустить'));
      },
    }, c.label)));
    if (devices.every((d) => d.kind !== 'audioinput' || !d.label)) note.textContent = 'Имена входов видны, когда микрофон включён.';
  }
  return h('div', { class: 'input-row' },
    h('div', { class: 'panel-title' }, 'Вход звука'), status,
    h('button', { class: 'btn btn-teal', onclick: open }, '🎚 Выбрать вход'), list, note,
    h('p', { class: 'hint' }, 'Звуковая карта: гитару — кабелем 6,3 мм в карту, карту — в планшет (USB-C), наушники — в гнездо карты. Реверберацию и хорус гитары — в ноль. Громкость записи на карте подберите по полоске в «Проверке звука».'));
}

function dadScreen(el, params, app) {
  app.akkordiy.pose('think');
  app.akkordiy.hide();
  const open = () => { el.replaceChildren(); panelScreen(el, app, params.loaded ? 'Прогресс загружен ✓' : ''); };
  if (params.pass) open(); else dadGate(el, app, open);
}

export function registerDad() {
  registerScreen('dad', { mount: dadScreen });
}

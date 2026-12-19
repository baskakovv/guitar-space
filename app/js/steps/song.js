// Шаг song: песня под оркестр. Дорожка нот, счёт, оркестр через synth+транспорт, микрофон размечает ноты сразу,
// в конце judgeSong → звёзды. Удобства: 🐾 ждущий режим, 🔁 повтор кусочка, метки «рано/вовремя/поздно», легенда пальцев.
// perform: true (этюды и песни-выступления) — «👀 Смотри → 🐾 Репетиция → 🎤 Выступление»: голосовой отсчёт, метроном без оркестра,
// строгая оценка, лесенка темпа. Порог: в уроке «Дальше» открывается только после ≥ 2★ (и у обычных песен урока), в тренировке — всегда.
// concert: true — сразу отсчёт и выступление (без «Смотри» и обязательной репетиции), «Дальше» — после первого выступления.
// Жёлтый/красный уровень после трёх неудач подряд: «🟢 Сыграть зелёным» — те же такты на зелёном уровне, своя лесенка.
import { MUSICIANS, bandParts, musiciansOf } from '../core/band.js';
import { h } from '../ui/screens.js';
import { createSongScene } from '../ui/scene/scene.js';
import { createBackdrop, placeAkkordiy } from '../ui/scene/backdrop.js';
import { missedNow } from '../ui/scene/logic.js';
import { hintFrets } from '../ui/visuals/fret-hint-logic.js';
import { createFingerLegend } from '../ui/visuals/finger-legend.js';
import { renderHand } from '../ui/visuals/hand.js';
import { leftFingerFor } from '../ui/visuals/geometry.js';
import { createFretTip } from '../ui/fret-tip.js';
import { createSongTempo } from '../ui/song-tempo-ctl.js';
import { explain } from '../ui/explain.js';
import { micEnableButton } from '../ui/mic-enable.js';
import { createTransport } from '../audio/scheduler.js';
import { timeline, orchestra, loadSong } from '../core/song.js';
import { baseTempo, startTempo } from '../core/tempo.js';
import { tempoText } from '../core/song-tempo.js';
import { tempoLadder, countIn, loopsForMinNotes } from '../core/perform.js';
import { createCountStrip } from '../ui/count-strip.js';
import { fingerTerm } from '../core/terms.js';
import { freqToMidi, parseSF } from '../core/notes.js';
import { createDullWatch, slipOf } from '../core/fret-watch.js';
import { hearStrum, isStrum } from '../core/chords.js';
import { recordSong, recordTraining, grantTrainingCaps, addDay } from '../store/progress.js';
import { album as sharedAlbum } from '../store/album.js';
import { durationText } from '../core/album-format.js';
import { createPlayback } from '../ui/playback.js';
import { startPerfTake } from './perf-recorder.js';
import { getStream } from './record.js';
import { ensureMic, micOk, listen, voiceTalking, muteFor, shortenMute, createManual } from './mic-util.js';
import {
  classifyTiming, matchOnset, expectedNow, pitchOk, createWaitLogic, toggleLoopBar, loopPass, tempoAdvice,
  songFingers, defaultFinger, scheduleItems, formLength,
  dropLeaks, leakItems, isScorableOnset, firstBarNo, isFullSong, defaultTogether, applySongResult, noStarsPlan, afterWaitPass,
  songGate, judgeTiming, rhythmBonus, perfTakeAction, saveTake, nextLadderStep, slowerStep, perfNextAllowed, loopTimeline, perfItems, countInSchedule,
  perfSummary, perfSummaryText, stepBest, songNextAllowed, createSpeaker, perfOptions, hasGreenLevel, judgePass, trustLatency, sceneView,
  wasSeen, markSeen,
} from './song-logic.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const RING_MS = 200; // через столько после удара по аккорду струны звенят ровно
const DAD = 'Фёдор играет свою партию, а оркестр приложения играет остальное. «Вместе»: приложение подыгрывает его строку колокольчиком, без оценки. «Сам»: оценка и звёзды. 🐾 «Жду» останавливает дорожку на каждой ноте. 🔁 «Кусочек» крутит выбранные такты. Метки «рано / вовремя / поздно» тихие. Зелёный обод и ✓ — верно, красный и ✕ — не та нота, серая — пропущена.';
const DAD_PERFORM = 'Сначала Аккордий играет сам (микрофон не слушает). Потом репетиция: дорожка ждёт каждую ноту. Потом выступление: отсчёт голосом, метроном, строгая оценка (не та струна — ноль). Темп растёт ступенями. В уроке «Дальше» откроется после двух звёзд; после трёх неудач подряд Аккордий предложит помедленнее или порепетировать.';
const DAD_CONCERT = 'Концерт: сразу отсчёт голосом и выступление под метроном, без «Смотри» и репетиции (репетицию можно включить кнопкой). Строгая оценка, звёзды; «Дальше» — после первого выступления.';
const PHASE_TAG = { watch: '👀 Смотри', rehearse: '🐾 Репетиция', perform: '🎤 Выступление' };

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  // песня из песенника приходит целиком в step.songData; остальные — из контента по id
  const song = step.songData ? loadSong(structuredClone(step.songData)) : await app.content.song(step.song);
  let level = step.level ?? 'green'; // выступление может перейти на зелёный уровень («🟢 Сыграть зелёным»)
  const repeats = step.repeats ?? 1;
  const listenOnly = Boolean(step.listenOnly);
  const perform = Boolean(step.perform) && !listenOnly; // выступление: Смотри → Репетиция → Выступление
  const concert = perform && Boolean(step.concert); // концерт: сразу выступление, без порога
  const training = ui.info?.training ?? null; // id тренировки: экран «Тренировки» передаёт его через inline-урок
  const gated = songGate({ training, lessonId: ui.lesson?.id, listenOnly }); // порог «Дальше» ≥ 2★ — только в уроке
  // «уже было в этом уроке»: показ — на урок и песню, «Теперь репетиция» — на урок, вступление и репетиция — ещё и на сам шаг
  const stepAt = `${ui.info?.index ?? 0}|${step.level ?? 'green'}|${(step.bars ?? []).join('-')}`;
  const seenKey = (what, at = stepAt) => [what, ui.lesson?.id ?? training ?? 'free', what === 'rehsay' ? '' : song.id, at ?? ''].join('|');
  // песня на аккордах: удар по трём струнам микрофон слышит не так уверенно, как ноту, — порог звёзд такую песню не держит
  const strums = Object.values(song.bars ?? {}).flat(2).some((n) => Array.isArray(n?.sf) && n.sf.length >= 3);
  const settingsNow = () => app.progress.get().settings;
  const synth = app.audio.synth, ctx = app.audio.ctx;
  const nForm = formLength(song, level);
  const range = step.bars ? [step.bars[0], step.bars[1]] : [0, nForm - 1];
  // совет по темпу считается от папиного стартового темпа (настройка «Всё помедленнее»), а не от «чистого» base
  const base = startTempo(baseTempo(step, song, level), settingsNow());
  let tempo = base;
  const songTempo = () => song.tempo?.[level] ?? base; // 100 % — темп песни на уровне, даже если шаг начинается медленнее
  let fullSong = isFullSong(song, level, step.bars);
  const full = timeline(song, level, { bars: step.bars });
  let fingerSpec = step.finger ?? defaultFinger(full.events);
  const used = [...new Set(songFingers(full.events, fingerSpec))].filter(Boolean);
  const canJudge = () => micOk(app) && !listenOnly;
  let together = !listenOnly && defaultTogether({ record: app.progress.get().songs?.[song.id]?.[level], double: step.double });

  ui.layout('wide');
  ui.pose('guitar');
  ui.showDadTip(step.dad ?? (concert ? DAD_CONCERT : perform ? DAD_PERFORM : DAD));
  if (!listenOnly) ensureMic(app);

  // ---------- каркас ----------
  const root = h('div', { class: 'sg' });
  const legendHost = h('div', { class: 'sg-legend-fl' });
  const result = h('div', { class: 'sg-result', hidden: true });
  const sceneHost = h('div', { class: 'sg-scene' });
  const loopRow = h('div', { class: 'sg-loop', hidden: true }, h('span', { class: 'sg-loop-cap' }, 'Такты:'));
  const ctl = h('div', { class: 'sg-ctl' });
  root.append(h('div', { class: 'sg-stage' }, sceneHost, result), loopRow, ctl); // итог накрывает всю сцену
  stage.append(root);
  ui.onCancel(() => { teardown(); root.remove(); });

  const openExplain = (item) => (settingsNow().explainTaps === false ? Promise.resolve() : explain(item, { app }));
  const legend = settingsNow().fingerLegend !== false
    ? createFingerLegend(legendHost, { active: used, onExplain: settingsNow().explainTaps === false ? undefined : (key) => openExplain(fingerTerm(common, key)) })
    : null;

  // ---------- сцена: гриф, дорожка, живой фон, Аккордий ----------
  const backdrop = createBackdrop(stage.closest?.('.screen') ?? null);
  let cheering = false; // десять подряд: Аккордий радуется полторы секунды и снова берёт гитару, молча
  const calmDown = () => { if (cheering) { cheering = false; ui.pose('guitar'); } };
  let scene = null, sceneFrets = 0;
  function buildScene() {
    scene?.destroy();
    sceneFrets = hintFrets(song, level); // 0 — одни открытые струны: грифа нет, дорожка выше; место постоянно весь шаг
    scene = createSongScene(sceneHost, {
      neck: sceneFrets > 0, frets: sceneFrets || 5, showFingers: settingsNow().fingerLegend !== false,
      onHeat: (k) => backdrop.warm(k),
      onStreak: (n) => { if (n % 10) return; cheering = true; ui.pose('celebrate'); ui.later(1500, calmDown); },
      onLayout: (l) => {
        const r = sceneHost.getBoundingClientRect();
        placeAkkordiy(l.cat, r);
        sceneHost.style.setProperty('--tip-right', `${l.cat ? Math.round(r.width - l.cat.x + 8) : 12}px`); // карточка fret-tip — левее кота, иначе он её закрывает
      },
    });
    if (legend) scene.legendHost.append(legendHost);
    // мини-левая рука рядом с легендой: показывает палец ладовой ноты (только если в куске есть ладовые ноты)
    hand?.destroy(); hand = null; leftLit = undefined;
    if (timeline(song, level, { bars: step.bars }).events.some((e) => topFretted(e))) {
      const box = h('div', { class: 'sg-hand', 'aria-hidden': 'true' });
      scene.legendHost.append(box);
      hand = Object.assign(renderHand(box, { hand: 'left', compact: true }), { box });
    }
  }
  /** Ладовая нота события с наибольшим ладом → {sf, fret} или null (открытые струны не в счёт). */
  function topFretted(e) {
    let best = null;
    for (const sf of e?.sf ?? []) { const { fret } = parseSF(sf); if (fret > 0 && (!best || fret > best.fret)) best = { sf, fret }; }
    return best;
  }
  let hand = null, leftLit;
  buildScene();
  const fretTip = createFretTip(sceneHost, { app, ui });

  // ---------- управление ----------
  let practice = 'song'; // song | wait | loop
  let nextShown = false; // «Дальше» урока на экране (стоит в правом нижнем углу, на месте «Играть»)
  let loopSel = null;
  let running = false, stopReq = false;
  let playResolve = null;
  // реплики: say — сразу (обрывает очередь итога), speaker.speak — очередь реплик итога (см. createSpeaker)
  const speaker = createSpeaker((l, pose) => ui.say(l, pose));
  const say = (l, pose) => { speaker.cancel(); return ui.say(l, pose); };
  const tempoCtl = createSongTempo({ tempo, full: songTempo(), onChange: (t) => { say(t < tempo ? common.tempoSlow : common.tempoFast); tempo = t; } });
  const waitBtn = h('button', { class: 'btn btn-ghost sg-toggle', 'aria-pressed': 'false', 'aria-label': 'Жду', onclick: () => pickPractice('wait') }, '🐾', h('span', {}, 'Жду'));
  const loopBtn = h('button', { class: 'btn btn-ghost sg-toggle', 'aria-pressed': 'false', 'aria-label': 'Кусочек', onclick: () => pickPractice('loop') }, '🔁', h('span', {}, 'Кусочек'));
  const modeBtn = h('button', { class: 'btn btn-ghost sg-mode-btn', hidden: listenOnly, onclick: () => setTogether(!together) });
  const goBtn = h('button', { class: 'btn btn-gold sg-go', 'data-main': true, onclick: () => onGo() }, '▶ Играть');
  // ошибся посреди песни — сразу этот же прогон заново: только отсчёт, без реплик и без показа
  const restartBtn = h('button', { class: 'btn btn-ghost sg-restart', hidden: true, onclick: () => restart() }, '⟲ Заново');
  const manual = createManual({ app, ui, label: 'Получилось ✓', onClick: () => manualHit() });
  // выступление: свои кнопки фаз вместо «Вместе/Сам», «Жду», «Кусочек» и темпа (темп ведёт лесенка)
  const rehLabel = h('span', {}, 'Ещё раз');
  const rehBtn = h('button', { class: 'btn btn-ghost sg-toggle', hidden: true, onclick: () => choose('rehearse') }, '🐾', rehLabel);
  const perfBtn = h('button', { class: 'btn btn-gold sg-go', hidden: true, onclick: () => choose('perform') }, '🎤 Выступление');
  // выступление: объяснение шага и показ заново — только по кнопке (сам показ — один раз за урок)
  const showBtn = h('button', { class: 'btn btn-ghost sg-toggle sg-show', hidden: true, 'aria-label': 'Покажи', onclick: () => { showAsked = true; choose('watch'); } }, '👀', h('span', {}, 'Покажи'));
  let showAsked = false;
  ctl.append(tempoCtl.el, modeBtn, waitBtn, loopBtn, rehBtn, showBtn, manual.el, perfBtn, restartBtn, goBtn);
  // выступление без микрофона: ни репетиции, ни выступления не будет — даём включить его прямо тут (кнопка прячется сама, когда микрофон ok)
  if (perform && !micOk(app)) ctl.append(micEnableButton(app, { onOk: () => manual.hide() }));
  // горячие клавиши и педаль: тот же обработчик, что у кнопки; пока идёт прогон, режимы и темп заблокированы (кнопки disabled), и клавиши молчат
  const live = (b) => !b.hidden && !b.disabled;
  ui.hotkeys?.bind(perform ? {
    // Пробел/педаль: «Стоп» во время прогона, иначе «Выступление»; W и R/PageUp — репетиция. Пока идёт прогон, а нажать нечего
    // (репетиция до первого полного прохода), клавиша молчит: не уходит ни в «Дальше», ни в «Шаг заново» плеера
    main: () => { const b = [goBtn, perfBtn].find(live); if (!b) return running; b.click(); return true; },
    again: () => { const b = [restartBtn, rehBtn].find(live); if (!b) return running; b.click(); return true; },
    wait: rehBtn,
  } : {
    main: goBtn, slower: tempoCtl.down, faster: tempoCtl.up, loop: loopBtn, wait: waitBtn, mode: modeBtn,
    // R/PageUp: пока ждём «Играть» — сыграть, иначе шаг заново (базовый «Ещё раз»); итог перекрывает это своим слоем
    again: () => { if (running) { restart(); return true; } if (playResolve && result.hidden) { onGo(); return true; } return false; },
  });
  if (!micOk(app) && !listenOnly) { manual.show(); manual.note(true); }

  const bars = []; for (let i = range[0]; i <= range[1]; i++) bars.push(i);
  // выбор кусочка: toggleLoopBar работает с номерами внутри диапазона шага; loopSel хранится в номерах такта формы
  const barChips = bars.map((i, k) => h('button', {
    class: 'sg-chip', 'aria-label': `Такт ${song.pickup ? i : i + 1}`,
    onclick: () => {
      const nx = toggleLoopBar(loopSel ? [loopSel[0] - range[0], loopSel[1] - range[0]] : null, k, bars.length);
      loopSel = nx ? [nx[0] + range[0], nx[1] + range[0]] : null;
      paintLoop();
    },
  }, String(song.pickup ? i : i + 1)));
  loopRow.append(...barChips);
  function paintLoop() { barChips.forEach((b, k) => b.classList.toggle('in', Boolean(loopSel) && bars[k] >= loopSel[0] && bars[k] <= loopSel[1])); }

  function setPractice(m) {
    if (running) return;
    practice = m;
    waitBtn.classList.toggle('on', m === 'wait'); waitBtn.setAttribute('aria-pressed', String(m === 'wait'));
    loopBtn.classList.toggle('on', m === 'loop'); loopBtn.setAttribute('aria-pressed', String(m === 'loop'));
    loopRow.hidden = m !== 'loop';
    if (m === 'song') delete root.dataset.mode; else root.dataset.mode = m;
    scene.phase(m === 'wait' ? '🐾 Жду тебя' : m === 'loop' ? '🔁 Кусочек' : '');
    scene.learn(sceneView(m, perform));
    if (m === 'wait') say(common.song.wait);
    if (m === 'loop' && !loopSel) say(common.song.loop);
  }
  // выбор кнопкой: прошлый прогон убираем — большой гриф сразу показывает первую ноту, а не пустоту после последней
  function pickPractice(m) {
    if (running) return;
    setPractice(practice === m ? 'song' : m);
    showStatic();
  }
  function setTogether(on) {
    if (running || !result.hidden) return;
    together = Boolean(on) && !listenOnly;
    modeBtn.replaceChildren(h('span', {}, together ? '🔔' : '🎸'), h('span', {}, together ? 'Вместе' : 'Сам'));
    modeBtn.setAttribute('aria-label', together ? 'Вместе: приложение подыгрывает' : 'Сам: оценка и звёзды');
    modeBtn.classList.toggle('on', together);
  }
  setTogether(together);
  if (step.practice === 'wait') setPractice('wait'); // пьески песенника стартуют в «🐾 Жду»
  // ---------- фазы выступления ----------
  // watch | rehearse | perform; rehearsed — был полный проход репетиции («Выступление» открыто; на концерте — сразу, см. performFlow)
  let phase = perform ? 'watch' : null, rehearsed = false;
  function setPhase(p, t) {
    phase = p;
    root.dataset.mode = p;
    ui.cue?.(p === 'watch' ? 'listen' : 'guitar', { big: p === 'rehearse' }); // в «Смотри» ребёнок только слушает
    scene.phase(p === 'perform' ? `${PHASE_TAG[p]} · ${tempoText(t, songTempo())}` : PHASE_TAG[p]);
    rehLabel.textContent = p === 'rehearse' ? 'Ещё раз' : 'Репетиция';
    refreshCtl();
  }
  // выбор кнопкой: на паузе — сразу; во время прогона — запомнить и остановить прогон (решение примет сценарий)
  let choiceRes = null, pending = null;
  function choose(v) {
    if (choiceRes) { const r = choiceRes; choiceRes = null; r(v); return; }
    pending = v; stopReq = true;
  }
  function refreshPerformCtl(overlay) {
    tempoCtl.el.hidden = true;
    for (const b of [waitBtn, loopBtn, modeBtn]) b.hidden = true;
    const busy = overlay || (running && phase !== 'rehearse'); // репетицию можно перезапустить или сменить на выступление прямо по ходу
    rehBtn.hidden = busy || phase === 'watch' || (running && phase === 'rehearse'); // во время репетиции — «Заново»
    perfBtn.hidden = busy || !rehearsed;
    showBtn.hidden = busy || concert || phase === 'watch';
    restartBtn.hidden = overlay || !running || phase === 'watch';
    goBtn.hidden = overlay || !running || phase === 'rehearse';
    goBtn.textContent = '■ Стоп';
    goBtn.classList.remove('btn-gold'); goBtn.classList.add('btn-ghost');
    ctl.classList.toggle('has-result', overlay);
    ctl.classList.toggle('has-next', nextShown && !overlay);
  }
  // пока идёт прогон или открыт итог, режимы и темп не меняются
  function refreshCtl() {
    const overlay = !result.hidden;
    // «Получилось ✓» (без микрофона) нужна, только пока дорожка ждёт ноту: в остальное время она ничего не делает и теснит ряд
    const waiting = running && (perform ? phase === 'rehearse' : practice === 'wait');
    ctl.classList.toggle('no-manual', !waiting);
    if (perform) { refreshPerformCtl(overlay); return; }
    waitBtn.disabled = loopBtn.disabled = modeBtn.disabled = running || overlay;
    tempoCtl.setDisabled(running);
    tempoCtl.el.hidden = running || overlay; // во время игры — только «Стоп» и «Заново»: выключенные кнопки не мешают
    restartBtn.hidden = !running || overlay;
    // под итогом кнопки внизу прячем: они закрыты карточкой или выключены, а слова на них мешают «Дальше»
    // «Дальше» урока занимает правый нижний угол: «Играть» уступает ему место, а во время прогона уступают переключатели (они выключены)
    const tight = overlay || running;
    for (const b of [waitBtn, loopBtn]) b.hidden = tight;
    modeBtn.hidden = tight || listenOnly;
    goBtn.hidden = overlay || (nextShown && !running);
    ctl.classList.toggle('has-result', overlay);
    ctl.classList.toggle('has-next', nextShown && !overlay);
    goBtn.textContent = running ? '■ Стоп' : '▶ Играть';
    goBtn.classList.toggle('btn-gold', !running); goBtn.classList.toggle('btn-ghost', running);
  }
  function setRunning(on) { // пальчик-подсказка — к «Играть», но не к «Стоп» во время игры; body[data-run] — «идёт игра» для любого прогона («Жду», репетиция, «Смотри»)
    running = on; refreshCtl();
    if (on) { goBtn.removeAttribute('data-main'); document.body.dataset.run = '1'; } else { goBtn.setAttribute('data-main', ''); delete document.body.dataset.run; }
  }
  if (perform) refreshCtl(); // выступление: с самого начала только свои кнопки (пока Аккордий говорит — ни одной)
  let restartReq = false;
  function restart() {
    if (!running) return;
    if (perform) { if (phase !== 'watch') choose(phase === 'rehearse' ? 'rehearse' : 'perform'); return; }
    restartReq = true; stopReq = true;
  }
  /** Прогон оборвали кнопкой «Заново»: сразу этот же прогон. */
  const takeRestart = () => { if (!restartReq) return false; restartReq = false; return true; };
  function onGo() {
    if (running) { stopReq = true; return; }
    if (!result.hidden) { closeResult('again'); return; } // «Играть» при открытом итоге = ещё раз
    playResolve?.('play');
  }

  // ---------- дорожка ----------
  let cur = null; // cur — текущий прогон {kind, ...}
  let learnedLatency = null; // задержка, уверенно замеренная по прогону этого шага (пока настоящая неизвестна), только для живых меток
  function loadScene(tl, count, bars, countLabels = null) {
    scene.load({ events: tl.events, rests: tl.rests, beatsPerBar: tl.beatsPerBar, countInBeats: tl.countInBeats, totalBeats: tl.totalBeats, firstBarNo: firstBarNo(song, bars), fingers: songFingers(tl.events, fingerSpec), count, countLabels });
  }
  /** Услышанная нота для «Не та: слышу…»: микрофон не дал высоты — null. */
  const heardMidi = (freq) => (freq > 0 ? Math.round(freqToMidi(freq)) : null);
  let lastFinger;
  /** Палец левой руки одиночной ладовой ноты события (иначе null): его подсвечивает мини-рука. */
  const leftOf = (e) => { const top = e && e.sf.length === 1 ? topFretted(e) : null; return top ? leftFingerFor(top.fret, e.leftFinger ?? null) : null; };
  function paintFinger(f, e = null) {
    const left = leftOf(e);
    if (hand && left !== leftLit) { leftLit = left; hand.setHighlight(left == null ? null : String(left)); hand.box.dataset.lit = String(left ?? ''); }
    if (f === lastFinger) return;
    lastFinger = f;
    legend?.setActive(f ?? null); legend?.setPlaying(f ?? null);
  }
  function showStatic() { // покой: первая нота на линии «сейчас»
    loadScene(timeline(song, level, { bars: step.bars }), true, step.bars);
    paintFinger(null);
  }

  // ---------- звук ----------
  let passTempo = tempo; // темп текущего прогона: фиксируем в начале, им же считаем итог и рекорд
  // спасённые музыканты: записи качаются заранее, а не успели — песня играет прежним звуком
  const band = app.audio.band, musicians = app.bandAll ? MUSICIANS : [...new Set([...musiciansOf(app.progress.get(), app.content.planets ?? { planets: [] }), ...(step.guests ?? [])])]; // guests — музыкант пришёл в гости на этот урок
  if (musicians.length) band?.load(musicians);
  const playItem = (it, when) => {
    const sec = (it.dur * 60) / passTempo;
    if (it.kind === 'click') synth.click(when, it.accent);
    else if (it.kind === 'band') band.play({ inst: it.inst, hit: it.hit, midi: it.midi, when, dur: Math.max(0.2, sec), gain: it.gain });
    else if (it.kind === 'bell') synth.bell(it.midi, when, { gain: it.gain, dur: Math.max(0.5, sec) });
    else synth.pluck(it.midi, when, { gain: it.gain, dur: Math.min(1.8, Math.max(0.4, sec)) });
  };
  let transport = null, raf = 0, waitIv = 0, glideRaf = 0, wrongTimer = 0, strip = null;
  function teardown() { speaker.cancel(); if (listenOnly || cur?.mute) shortenMute(app, 1000); if (cur?.count) app.voice?.cancelScheduled?.(); delete document.body.dataset.run; transport?.stop(); synth.cancel?.(); cancelAnimationFrame(raf); cancelAnimationFrame(glideRaf); clearInterval(waitIv); clearTimeout(wrongTimer); scene.destroy(); strip?.destroy(); backdrop.destroy(); placeAkkordiy(null); legend?.destroy(); tempoCtl.destroy(); fretTip.destroy(); hand?.destroy(); }

  // ---------- микрофон ----------
  // утечка звука приложения сравнивается по моменту, когда звук вышел из колонки: атака минус задержка микрофона
  const notLeak = (pass, o) => dropLeaks([{ tMs: o.tMs - pass.latencyMs, freq: o.freq }], pass.leaks, pass.expected).length > 0;
  // «глухо» и «палец соскочил?»: не в выступлении, концерте и «Слушай»; «глухо» — не чаще раза в 20 с (сторож), «соскочил» — раза в 8 с
  const SLIP_GAP_MS = 8000;
  const tipsOn = () => !listenOnly && !concert && !(perform && phase === 'perform');
  const dullWatch = createDullWatch();
  let dullFinger = null, gotNote = false, lastLevelT = null, lastSlipAt = -Infinity;
  /** Ладовая нота, которую ждут в момент щипка: в «Жду» — ожидаемая, в прогоне — ближайшая по времени к щипку. */
  function pluckEvent(tMs) {
    if (cur.kind === 'wait') return waitLogic?.expected() ?? null;
    if (cur.startMs == null) return null;
    let best = null, bestErr = cur.windowMs ?? Infinity;
    for (const e of cur.events) { const err = Math.abs(tMs - (cur.startMs + e.beat * cur.msPerBeat + (cur.latencyMs ?? 0))); if (err <= bestErr) { best = e; bestErr = err; } }
    return best;
  }
  /** Приложение молчит: «Жду» или проход без колокольчика и оркестра. Под их звук подавитель эха глушит высоту ребёнка — «глухо» соврёт. */
  const appSilent = () => cur?.kind === 'wait' || (cur?.kind === 'song' && !cur.leaks?.length);
  function onDull(r) {
    if (r !== 'dull' || !tipsOn()) return;
    fretTip.show('dull', { finger: dullFinger, quiet: cur?.kind !== 'wait' }); // в проходе — без голоса: пока Аккордий говорит, щипки не слышны
  }
  listen(app, ui, 'onset', (ev) => {
    if (!cur || !tipsOn() || !(ev.freq > 0) || voiceTalking(app)) return;
    if (cur.kind === 'song' && cur.leaks && !notLeak(cur, { tMs: ev.tMs ?? performance.now(), freq: ev.freq })) return; // звук оркестра, а не гитара
    // только одиночная ладовая нота и тишина приложения: у аккорда часто нет одной высоты — «глухо» на чистом аккорде
    const e = pluckEvent(ev.tMs ?? performance.now()), top = appSilent() && e?.sf?.length === 1 ? topFretted(e) : null;
    dullFinger = top ? leftFingerFor(top.fret, e.leftFinger ?? null) : null;
    dullWatch.pluck(performance.now(), Boolean(top));
  });
  listen(app, ui, 'level', () => {
    const t = performance.now();
    if (lastLevelT != null && !gotNote) onDull(dullWatch.note(null, lastLevelT)); // кадр без высоты
    gotNote = false; lastLevelT = t;
  });
  listen(app, ui, 'note', (ev) => {
    gotNote = true;
    onDull(dullWatch.note(ev.midi ?? Math.round(freqToMidi(ev.freq)), performance.now()));
  });
  /** «Жду»: ждали ладовую ноту, а звучит её открытая струна — подсказка про палец (раз в 8 с). */
  function checkSlip(freq) {
    if (!tipsOn() || cur?.kind !== 'wait' || !(freq > 0)) return;
    const e = waitLogic.expected(), top = topFretted(e), t = performance.now();
    const slip = top ? slipOf(top.sf, heardMidi(freq)) : null;
    if (!slip || t - lastSlipAt < SLIP_GAP_MS) return;
    lastSlipAt = t;
    fretTip.show('slip', { finger: slip.finger });
  }
  listen(app, ui, 'onset', (ev) => {
    if (voiceTalking(app) || !cur) return;
    if (cur.events.some(isStrum)) return strumFeed(ev);
    if (!isScorableOnset(ev)) return;
    if (cur.kind === 'wait') return waitFeed(ev.freq);
    if (!cur.judged) return;
    // время атаки как есть: задержку микрофона (judgeTiming) учитывают и живые метки, и итоговая оценка
    const o = { tMs: ev.tMs ?? performance.now(), freq: ev.freq };
    if (!notLeak(cur, o)) return; // это оркестр или колокольчик, а не гитара ребёнка
    cur.onsets.push(o);
    const m = matchOnset({ events: cur.events, used: cur.used, tMs: o.tMs, startMs: cur.startMs, msPerBeat: cur.msPerBeat, latencyMs: cur.latencyMs, windowMs: cur.windowMs, freq: o.freq });
    if (!m) return;
    const ok = pitchOk(o.freq, cur.events[m.idx]);
    // used — место занято только верной нотой: посторонний звук (голос, задетая струна) раньше неё её не отнимает;
    // marked — для пропусков: опоздавшую ноту «пропуск» не съедает
    if (ok) cur.used.add(m.idx);
    cur.marked.add(m.idx);
    if (!ok && cur.events[m.idx].tech) return; // приём не расслышали — это не ошибка
    scene.mark(m.idx, ok ? 'hit' : 'wrong', { heard: ok ? null : heardMidi(o.freq) });
    if (ok) scene.tag(m.idx, classifyTiming(m.errMs, cur.windowMs));
  }, () => {
    if (!cur) return null;
    if (cur.kind === 'wait') return waitLogic?.expected()?.midis ?? null;
    return cur.judged ? expectedNow({ ...cur, nowMs: performance.now() }) : null;
  });

  // удар по трём струнам: даём им зазвенеть и смотрим, какой аккорд слышно (core/chords.js hearStrum)
  let ringing = false;
  function strumFeed(ev) {
    const pass = cur, wait = pass.kind === 'wait';
    if (ringing || (!wait && !pass.judged)) return;
    const o = { tMs: ev.tMs ?? performance.now(), freq: null };
    const m = wait ? { idx: waitLogic.index() } : matchOnset({ events: pass.events, used: pass.used, tMs: o.tMs, startMs: pass.startMs, msPerBeat: pass.msPerBeat, latencyMs: pass.latencyMs, windowMs: pass.windowMs });
    if (!m || m.idx >= pass.events.length) return;
    ringing = true; pass.marked?.add(m.idx); // пока слушаем, пропуском не считать
    ui.later(Math.max(0, RING_MS - (performance.now() - o.tMs)), () => {
      ringing = false;
      if (cur !== pass) return;
      const freq = hearStrum({ events: pass.events, idx: m.idx, frame: app.mic.frame?.() ?? null, freq: ev.freq });
      if (!freq) { pass.marked?.delete(m.idx); return; } // щелчок или стук, а не струны
      if (wait) return waitFeed(freq);
      o.freq = freq; pass.onsets.push(o); pass.used.add(m.idx);
      const ok = pitchOk(freq, pass.events[m.idx]);
      scene.mark(m.idx, ok ? 'hit' : 'wrong');
      if (ok) scene.tag(m.idx, classifyTiming(m.errMs, pass.windowMs));
    });
  }

  // ---------- объяснение: прогон останавливается, после «Понятно» ждём «Играть» ----------
  let gate = null, gateRes = null;
  ui.onExplain({
    pause() { if (running && cur?.kind !== 'wait') { stopReq = true; gate = new Promise((r) => { gateRes = r; }); } },
    resume() { gateRes?.(); gate = null; gateRes = null; },
  });

  // ---------- прогон под оркестр ----------
  // double — колокольчик на октаву выше поверх партии ребёнка («Вместе»); judged — размечать атаки микрофона
  function scoredPass(opts, { judged, double }) {
    const tl = timeline(song, level, opts), orch = orchestra(song, level, opts);
    passTempo = tempo;
    // «Сам»: приложение молчит, слышен только тихий метроном (если папа не включил «Оркестр в режиме «Сам»»)
    const silent = !listenOnly && !double && !settingsNow().orchestraSolo;
    const parts = silent ? [] : bandParts(song, level, opts, musicians.filter((i) => band?.has(i)));
    const items = scheduleItems({ orch, events: tl.events, kidPlays: listenOnly, double: Boolean(double), silent, band: parts, countInBeats: tl.countInBeats });
    // счёт голосом «раз, два, три, четыре» — когда играет ребёнок; в «Слушаем» — только цифры и щелчки
    const count = tl.countInBeats > 0 ? countInSchedule(song.meter[0], listenOnly ? null : common.countIn).slice(0, tl.countInBeats) : null;
    return runPass({ tl, items, bars: opts.bars, judged, mute: listenOnly, count });
  }
  // Выступление и «Смотри»: счёт по размеру (2/4 — два такта), метроном весь проход, оркестра нет. «Смотри» — приложение играет
  // партию, микрофон глух. Выступление — короткий кусок петлёй до 10 нот, голосовой отсчёт на долях, строгая оценка без затакта.
  function perfPass(kind, { judged = false } = {}) {
    const demo = kind === 'watch';
    const one = timeline(song, level, { bars: step.bars, countInBars: countIn(song.meter[0]).bars });
    const n = one.events.filter((e) => e.beat >= one.countInBeats).length, loops = demo ? 1 : loopsForMinNotes(n);
    const tl = demo ? one : loopTimeline(one, loops);
    passTempo = tempo;
    const count = countInSchedule(song.meter[0], demo ? null : common.countIn); // в «Смотри» — только цифры и щелчки
    // концерт с гостями — единственное выступление, где оркестр играет: это праздник, а не проверка «Сам»
    const parts = concert && step.guests && !demo && loops === 1 ? bandParts(song, level, { bars: step.bars, countInBars: countIn(song.meter[0]).bars }, musicians.filter((i) => band?.has(i))) : [];
    const items = [...perfItems({ tl, demo }), ...scheduleItems({ band: parts })].sort((a, b) => a.beat - b.beat);
    return runPass({ tl, items, bars: step.bars, judged: judged && !demo, mute: demo, count, strict: true });
  }
  // Один прогон по дорожке под транспорт (темп passTempo). items — звуки приложения; mute — глушить микрофон, пока приложение играет партию;
  // count — отсчёт [{beat, line, label}]: цифры на дорожке и голос на долях; strict — оценка выступления (judgePerform).
  function runPass({ tl, items, bars, judged, mute = false, count = null, strict = false }) {
    loadScene(tl, true, bars, count?.map((c) => c.label));
    // полоска «1 и 2 и 3 и 4 и» над дорожкой, пока идёт счёт; затакт помечен «вступай здесь»
    strip?.destroy(); strip = null;
    if (tl.countInBeats > 0) {
      strip = createCountStrip({ beatsPerBar: tl.beatsPerBar, bars: tl.countInBeats / tl.beatsPerBar, pickupBeats: tl.events.filter((e) => e.beat < tl.countInBeats).map((e) => e.beat) });
      sceneHost.append(strip.el); strip.at(-1);
    }
    ui.pose('guitar');
    speaker.cancel(); app.voice?.stop?.(); // реплики итога и совета не накладываются на счёт нового прогона (и не договариваются после)
    const msPerBeat = 60000 / passTempo;
    const lead = 0.4;
    transport = createTransport(ctx, { tempo: passTempo });
    const { startTime } = transport.start(items.map((it) => ({ beat: it.beat, play: (when) => playItem(it, when) })), lead);
    const startMs = performance.now() + lead * 1000;
    // «Раз, Два, Три, Четыре» точно на доли (часы AudioContext, как у щелчков); без озвучки или в ?silent=1 — только щелчки и цифры
    for (const c of count ?? []) if (c.line) app.voice?.scheduleAt?.(c.line, startTime + (c.beat * msPerBeat) / 1000);
    if (mute) muteFor(app, tl.totalBeats * msPerBeat + lead * 1000 + 1500);
    document.body.dataset.run = '1'; // активный прогон: реплика остаётся в центре и короткой
    app.akkordiy?.clear?.(); // во время прогона реплика не закрывает дорожку
    const fing = songFingers(tl.events, fingerSpec);
    const leaks = leakItems(items, startMs, msPerBeat);
    const expected = tl.events.map((e) => ({ tSec: (startMs + e.beat * msPerBeat) / 1000, midis: e.midis }));
    // задержка микрофона и окно засчитывания — на каждый прогон: фильтр эха мог сойтись или папа поменял настройку.
    // Неизвестна — живые метки берут замер прошлых прогонов этого шага (learnedLatency), итог меряет её заново по самому прогону
    const tm = judgeTiming({ settings: settingsNow(), aec: app.mic.aecState?.() ?? null, msPerBeat });
    const latencyMs = tm.known ? tm.latencyMs : (learnedLatency ?? tm.latencyMs);
    cur = { kind: 'song', events: tl.events, onsets: [], used: new Set(), marked: new Set(), startMs, msPerBeat, judged, leaks, expected, latencyMs, known: tm.known, windowMs: tm.windowMs, extraFree: tm.extraFree, mute, count };
    const pass = cur;
    return new Promise((resolve) => {
      const end = (aborted) => {
        cancelAnimationFrame(raf); transport?.stop(); paintFinger(null); calmDown(); delete document.body.dataset.run; strip?.destroy(); strip = null;
        if (aborted) synth.cancel?.(); // долгая нота скрипки или тарелка не дотягивается после «Стоп»
        if (aborted && count) app.voice?.cancelScheduled?.(); // остановили на счёте: недосказанные «Три, Четыре» не звучат
        if (mute) shortenMute(app, 1000); // приложение замолчало: микрофон оживает через секунду, а не через конец песни
        let verdict = null;
        if (!aborted && judged) {
          const onsets = pass.onsets.filter((o) => notLeak(pass, o));
          const j = judgePass(tl.events, onsets, { strict, countInBeats: tl.countInBeats, msPerBeat, startMs, windowMs: pass.windowMs, latencyMs: pass.latencyMs, known: pass.known, extraFree: pass.extraFree });
          verdict = j.verdict;
          if (trustLatency(j.est)) learnedLatency = j.est.ms;
          // отметки — по итогу (с замеренной задержкой), а не живые: устройство, которое «опаздывает», не делает игру «поздней»
          verdict.results.forEach((r, i) => { scene.mark(i, r, { quiet: true }); scene.tag(i, null); });
        }
        cur = null;
        resolve({ aborted, verdict, tempo: passTempo, windowMs: pass.windowMs, msPerBeat });
      };
      const frame = () => {
        if (!ui.alive() || stopReq) return end(true);
        const b = (performance.now() - startMs) / msPerBeat;
        if (b >= tl.totalBeats + 0.6) return end(false);
        raf = requestAnimationFrame(frame); // следующий кадр заказан до рисования: сбой одного кадра не обрывает прогон и «Стоп»
        scene.update(b); strip?.at(b);
        if (judged) for (const i of missedNow({ events: tl.events, marked: pass.marked, beatNow: b, msPerBeat, windowMs: pass.windowMs, latencyMs: pass.latencyMs, fromBeat: strict ? tl.countInBeats : 0 })) { pass.marked.add(i); scene.mark(i, 'miss'); }
        const nxt = tl.events.findIndex((e) => e.beat >= b - 0.3);
        paintFinger(nxt >= 0 ? fing[nxt] : null, tl.events[nxt]);
      };
      raf = requestAnimationFrame(frame);
    });
  }

  // ---------- ждущий режим ----------
  let waitDone = null, waitLogic = null, waitBeat = 0;
  ui.onCancel(() => clearInterval(waitIv));
  function glide(to) {
    cancelAnimationFrame(glideRaf);
    const from = waitBeat, t0 = performance.now();
    const stepFn = () => {
      const k = Math.min(1, (performance.now() - t0) / 280), e = 1 - (1 - k) ** 3;
      waitBeat = from + (to - from) * e;
      scene.update(waitBeat);
      if (k < 1) glideRaf = requestAnimationFrame(stepFn);
    };
    glideRaf = requestAnimationFrame(stepFn);
  }
  function waitFinger() { const e = waitLogic.expected(); paintFinger(e ? cur.fing[cur.events.indexOf(e)] : null, e); scene.wait(e ? cur.events.indexOf(e) : cur.events.length); } // после последней ноты цели нет
  function waitFeed(freq) {
    const r = waitLogic.feed(freq);
    if (r.kind !== 'ignored') waitApply(r, freq);
  }
  function waitApply(r, freq = null) {
    const i = r.idx;
    clearTimeout(wrongTimer);
    if (r.kind === 'hit') {
      scene.mark(i, 'hit');
      waitFinger();
      if (waitLogic.isDone()) { waitDone?.('done'); return; }
      glide(waitLogic.beat());
    } else {
      checkSlip(freq);
      scene.mark(i, null); scene.mark(i, 'wrong', { heard: heardMidi(freq) }); // вторая ошибка подряд — новая: услышанная нота могла смениться
      // «неверно» гасим, только пока нота так и не сыграна (иначе сотрём настоящее попадание)
      wrongTimer = setTimeout(() => { if (cur?.kind === 'wait' && waitLogic.index() === i && !waitLogic.isHit(i)) scene.mark(i, null); }, 900);
    }
  }
  function manualHit() {
    if (cur?.kind === 'wait' && !waitLogic.isDone()) waitApply(waitLogic.confirm()); // тап ребёнка = верная нота: ждущий режим идёт дальше
  }
  async function waitPass(opts) {
    const tl = timeline(song, level, opts);
    speaker.cancel(); // недосказанные реплики итога не звучат поверх репетиции
    loadScene(tl, false, opts.bars);
    ui.pose('guitar');
    waitLogic = createWaitLogic(tl.events);
    cur = { kind: 'wait', events: tl.events, fing: songFingers(tl.events, fingerSpec) };
    waitBeat = waitLogic.beat(); scene.update(waitBeat); lastFinger = undefined; waitFinger();
    const out = await new Promise((resolve) => {
      clearInterval(waitIv);
      waitIv = setInterval(() => { if (stopReq || !ui.alive()) { clearInterval(waitIv); resolve('stop'); } }, 120);
      waitDone = (v) => { clearInterval(waitIv); resolve(v); };
    });
    cancelAnimationFrame(glideRaf); clearTimeout(wrongTimer); cur = null; paintFinger(null); calmDown();
    return out;
  }

  // ---------- итог ----------
  let resultRes = null;
  // Строка записи выступления на итоге: «📼 В альбоме ✓ · m:ss», «▶ Послушать», «🗑 Эту не надо»; ошибка — тихая строка
  let takePlayer = null;
  function stopTake() { takePlayer?.stop(); takePlayer = null; }
  function takeRow(take, albumNow) {
    if (!take) return null;
    if (!take.id) return h('div', { class: 'sg-take sg-take-fail' }, common.perf.takeFail ?? 'запись не сохранилась');
    const label = h('span', { class: 'sg-take-text' }, `📼 В альбоме ✓ · ${durationText(take.seconds)}`);
    const listen = h('button', { class: 'btn btn-teal sg-take-btn' }, '▶ Послушать');
    const drop = h('button', { class: 'btn btn-ghost sg-take-btn' }, '🗑 Эту не надо');
    listen.onclick = async () => {
      if (takePlayer) { stopTake(); listen.textContent = '▶ Послушать'; return; }
      try {
        const blob = await albumNow.get(take.id);
        takePlayer = createPlayback(app, { onend: () => { stopTake(); listen.textContent = '▶ Послушать'; } }).load(blob);
        listen.textContent = '⏸ Стоп';
        await takePlayer.play();
      } catch (e) { console.warn('take play', e); stopTake(); listen.textContent = '▶ Послушать'; }
    };
    drop.onclick = async () => {
      stopTake();
      try { await albumNow.remove(take.id); } catch (e) { console.warn('take remove', e); return; }
      label.textContent = 'Запись убрана';
      listen.remove(); drop.remove();
    };
    return h('div', { class: 'sg-take' }, label, listen, drop);
  }
  function showOverlay(children) {
    result.replaceChildren(...children);
    result.hidden = false;
    refreshCtl();
    return new Promise((r) => { resultRes = r; });
  }
  let offResultKeys = null;
  function closeResult(v) { stopTake(); offResultKeys?.(); offResultKeys = null; result.hidden = true; const r = resultRes; resultRes = null; refreshCtl(); r?.(v); }
  const btn = (cls, label, v) => h('button', { class: `btn ${cls}`, onclick: () => closeResult(v) }, label);
  // клавиши на итоге: PageDown/Space/Enter = «Дальше» (или «Сам»), R/PageUp = «Ещё раз»; привязаны к самим кнопкам карточки
  // withNext: false — Enter остаётся «Дальше» плеера (итог выступления: Пробел/педаль — «Быстрее», Enter — к следующему шагу)
  function bindResultKeys(again, forward, { withNext = true } = {}) {
    offResultKeys?.();
    offResultKeys = ui.hotkeys?.bind({ again, ...(forward ? { main: forward, ...(withNext ? { next: forward } : {}) } : {}) });
  }
  function showResult(verdict, canNext) {
    const st = verdict.stars;
    const again = btn('btn-ghost', '🔁 Ещё раз', 'again'), fwd = canNext ? btn('btn-gold', 'Дальше ▶', 'next') : null;
    const p = showOverlay([
      h('div', { class: 'sg-stars' }, ...[1, 2, 3].map((k) => h('span', { class: k <= st ? '' : 'off' }, '⭐'))),
      h('div', { class: 'sg-pct' }, `${Math.round(verdict.accuracy * 100)}%`),
      h('div', { class: 'sg-result-btns' }, again, fwd)]);
    bindResultKeys(again, fwd);
    return p;
  }
  // «Вместе» — тренировка: без звёзд, без рекорда; предлагаем сыграть самому
  function showTogetherDone() {
    const again = btn('btn-ghost', '🔁 Ещё раз', 'again'), fwd = btn('btn-gold', '🎸 Сам', 'solo');
    const p = showOverlay([
      h('div', { class: 'sg-stars' }, '🔔'),
      h('div', { class: 'sg-pct' }, 'Теперь сам?'),
      h('div', { class: 'sg-result-btns' }, again, fwd)]);
    bindResultKeys(again, fwd);
    return p;
  }
  // «Сам» без микрофона: звёзд нет, объясняем и предлагаем ещё раз. В уроке (порог) — ещё «🎤 Включить микрофон»: без звёзд дальше не пройти
  function showNoStars(more, withMic = false) {
    const again = btn('btn-ghost', '🔁 Ещё раз', 'again'), fwd = more ? btn('btn-gold', 'Дальше ▶', 'next') : null;
    const p = showOverlay([h('div', { class: 'sg-nomic' },
      h('div', { class: 'sg-stars' }, '🎤'),
      h('div', { class: 'sg-pct sg-pct-sm' }, 'Звёзды появятся, когда включён микрофон'),
      withMic ? micEnableButton(app) : null,
      h('div', { class: 'sg-result-btns' }, again, fwd))]);
    bindResultKeys(again, fwd);
    return p;
  }
  // Итог выступления: звёзды, процент и темп, разбор «вовремя / рано / поздно / не та струна»; кнопки — по лесенке и неудачам подряд
  function showPerfResult(v, { tempo: t, windowMs, offerFaster, opts, cap, inRhythm, take = null, albumNow = sharedAlbum }) {
    let again = null, fwd = null;
    const buttons = [];
    if (opts.advice) { // третья неудача подряд: помедленнее (ступень вниз) или репетиция; на жёлтом/красном — ещё зелёный уровень
      if (opts.slower) buttons.push(fwd = btn('btn-gold', '🐢 Помедленнее', 'slower'));
      else buttons.push(again = btn('btn-ghost', '🔁 Ещё раз', 'again'));
      const reh = btn(opts.slower ? 'btn-ghost' : 'btn-gold', '🐾 Порепетировать', 'rehearse');
      buttons.push(reh);
      if (opts.green) buttons.push(btn('btn-ghost', '🟢 Сыграть зелёным', 'green'));
      again ??= reh;
    } else {
      if (offerFaster) buttons.push(fwd = btn('btn-gold', '🐇 Быстрее', 'faster'));
      buttons.push(again = btn('btn-ghost', '🔁 Ещё раз', 'again'));
    }
    const p = showOverlay([
      h('div', { class: 'sg-stars' }, ...[1, 2, 3].map((k) => h('span', { class: k <= v.stars ? '' : 'off' }, '⭐'))),
      h('div', { class: 'sg-pct' }, `${Math.round(v.accuracy * 100)}% верно`),
      h('div', { class: 'sg-pct sg-pct-sm' }, `${tempoText(t, songTempo())} темпа`),
      h('div', { class: 'sg-pct sg-pct-sm' }, perfSummaryText(perfSummary(v, windowMs))),
      inRhythm ? h('div', { class: 'sg-pct sg-rhythm' }, '🥁 В ритм!') : null,
      takeRow(take, albumNow),
      cap ? h('div', { class: 'sg-pct sg-pct-sm' }, h('img', { src: `assets/caps/${cap.id}.webp`, alt: '', style: { height: '64px', verticalAlign: 'middle' } }), ` ${cap.label}!`) : null,
      h('div', { class: 'sg-result-btns' }, ...buttons)].filter(Boolean)); // replaceChildren(null) вставил бы текст «null»
    bindResultKeys(again, fwd, { withNext: false });
    return p;
  }
  ui.onCancel(() => { stopTake(); offResultKeys?.(); resultRes?.('stop'); speaker.cancel(); });

  // ---------- сценарий ----------
  let finishRes, over = false; const finished = new Promise((r) => { finishRes = r; });
  const showNext = () => { if (nextShown) return; nextShown = true; refreshCtl(); ui.setNext().then(() => { over = true; stopReq = true; finishRes('next'); }); };
  const waitAction = () => {
    paintFinger(null);
    return Promise.race([new Promise((r) => { playResolve = r; }), finished]).then((v) => { playResolve = null; return v === 'next' ? 'finish' : v; });
  };
  const afterAbort = async () => { if (gate) await gate; return waitAction(); }; // после объяснения ждём «Играть», сами не стартуем
  let rec = null, runs = 0, greenPath = false; // rec — лучшее за шаг {score, stars, tempo} (stepBest); greenPath — перешли на зелёный
  let tried = false; // ребёнок сам прошёл пьесу целиком («Репетиция», «Жду», «Вместе» с верными нотами)
  // заправка засчитывает и такую игру: оценки выступления нет, но топливо он заработал
  const stepResult = () => ({ score: rec?.score ?? (step._fuel && tried ? 0.5 : null), stars: rec?.stars ?? null, tempo: rec?.tempo ?? null, ...(greenPath ? { level: 'green' } : {}) });
  const speak = (lines, pose) => speaker.speak(lines, pose); // реплики итога: новый прогон их обрывает (runPass/waitPass)
  showStatic();
  if (!listenOnly) app.voice?.preload?.(Object.values(common.countIn ?? {})); // слова отсчёта — заранее, чтобы встать точно на доли (и в «Сам», и в выступлении)
  // выступление второй раз в этом уроке (шаг заново, вернулись с корабля) — без вступления: сразу игра, объяснение — по «👀 Покажи»
  if (!(perform && wasSeen(app, seenKey('intro')))) await ui.say(step.prompt, 'explain');
  if (!ui.alive()) return { score: null };
  if (perform) { markSeen(app, seenKey('intro')); return performFlow(); }

  let action = 'play';
  while (ui.alive()) {
    if (action === 'finish') break;
    if (!result.hidden) closeResult('stop');
    stopReq = false;
    setRunning(true);
    if (practice === 'song') {
      const solo = !together;
      const judged = canJudge(); // решаем на каждый прогон: микрофон мог включиться или пропасть
      const out = await scoredPass({ bars: step.bars, countInBars: countIn(song.meter[0]).bars }, { judged, double: !solo });
      setRunning(false);
      if (out.aborted) { action = takeRestart() ? 'play' : await afterAbort(); continue; }
      if (!solo) { // тренировка: метки на дорожке есть, итога нет
        if (out.verdict?.accuracy >= 0.3) tried = true;
        const c = await Promise.race([(say(settingsNow().orchestraSolo ? common.song.nowSoloBand : common.song.nowSolo), showTogetherDone()), finished]);
        if (c === 'solo') { setTogether(false); action = 'play'; } else if (c === 'again') action = 'play'; else if (c === 'stop' || !ui.alive()) break; else action = 'finish';
        continue;
      }
      runs++;
      let choice = 'next';
      if (out.verdict) {
        const v = out.verdict;
        rec = stepBest(rec, { accuracy: v.accuracy, stars: v.stars, tempo: out.tempo });
        app.progress.update((s) => applySongResult(s, { songId: song.id, level, solo, fullSong, verdict: v, tempo: out.tempo }, recordSong));
        const adv = tempoAdvice({ accuracy: v.accuracy, tempo: out.tempo, base, min: tempoCtl.range().min });
        const fin = runs >= repeats;
        const done = showResult(v, !fin);
        const lines = [pick(v.accuracy >= 0.6 ? common.praise : common.almost)];
        if (adv.line) lines.push(common[adv.line]);
        if (adv.action) { tempo = adv.tempo; tempoCtl.set(tempo); tempoCtl.hint(adv.action === 'slower'); }
        speak(lines, v.accuracy >= 0.6 ? 'celebrate' : 'oops');
        // порог урока: «Дальше» — только когда хоть один прогон «Сам» был на ≥ 2★ (rec.tempo — темп такого прогона)
        if (songNextAllowed({ gated: gated && !strums, fin, best: rec })) showNext();
        choice = await Promise.race([done, finished]);
      } else if (!listenOnly) { // без микрофона оценки нет: честно говорим, что звёзды ждут микрофон
        say(common.song.noMic);
        const plan = noStarsPlan(runs, repeats, { gated: gated && !strums });
        if (plan.showNext) showNext(); // как на пути с оценкой: «Дальше» урока доступно, пока карточка открыта
        choice = await Promise.race([showNoStars(plan.more, gated && !strums), finished]);
      } else if (runs >= repeats) showNext();
      if (choice === 'again') { runs = Math.max(0, runs - 1); action = 'play'; continue; }
      if (choice === 'stop' || !ui.alive()) break;
      if (runs >= repeats) { action = await waitAction(); continue; }
      action = 'play';
    } else if (practice === 'wait') {
      const out = await waitPass({ bars: step.bars, countInBars: 1 });
      setRunning(false);
      if (out === 'stop' && takeRestart()) { action = 'play'; continue; }
      // Полный проход «Жду» — настоящая практика (ребёнок сам играл каждую ноту), он идёт в счёт прогонов; «Дальше» он открывает
      // только без порога («Мои песни»): в уроке порог — «Сам» на ≥ 2★. Проход «Вместе» в счёт не идёт: оркестр играет за ребёнка.
      if (out === 'done') tried = true;
      const aw = afterWaitPass(out, runs, repeats, { gated: gated && step.practice !== 'wait' }); // шаг «в Жду» засчитывает проход «Жду», как «Мои песни»
      if (aw.leaveWait) { runs = aw.runs; setPractice('song'); if (aw.showNext) showNext(); await say(common.song.waitDone, 'celebrate'); }
      action = await waitAction();
    } else {
      if (!loopSel) { setRunning(false); say(common.song.loop); action = await waitAction(); continue; }
      for (let k = 0; ui.alive() && !stopReq; k++) {
        const out = await scoredPass(loopPass(k, loopSel, song), { judged: canJudge(), double: together });
        if (out.aborted) break;
        await new Promise((r) => ui.later(500, r));
      }
      setRunning(false);
      action = takeRestart() ? 'play' : await afterAbort();
    }
  }
  if (!ui.alive()) return { score: null };
  transport?.stop(); cancelAnimationFrame(raf); speaker.cancel();
  return stepResult();

  // ---------- выступление: 👀 Смотри → 🐾 Репетиция → 🎤 Выступление ----------
  async function performFlow() {
    let ladder = step.ladder ?? tempoLadder(base); // первое выступление — на нижней ступени
    let idx = 0, failStreak = 0, saidRehearse = wasSeen(app, seenKey('rehsay', null));
    // запасной зелёный путь: у песни есть зелёный уровень с этими тактами, а шаг — жёлтый или красный
    const greenOk = level !== 'green' && hasGreenLevel(song, step.bars, formLength(song, 'green'));
    if (!gated) showNext(); // тренировка (и любая игра вне урока): «Дальше ▶» есть всегда
    rehearsed = concert || wasSeen(app, seenKey('reh')); // концерт: «Выступление» открыто сразу, репетиция — по желанию; репетировал в этом уроке — тоже
    const waitChoice = () => {
      paintFinger(null); refreshCtl();
      return Promise.race([new Promise((r) => { choiceRes = r; }), finished]).then((v) => { choiceRes = null; return v === 'next' ? 'finish' : v; });
    };
    // прогон прерван: кнопкой («Ещё раз», «Выступление») — её выбор; объяснением или «Стоп» — ждём кнопку, сами не стартуем
    const afterStop = async () => { if (pending) return pending; if (gate) await gate; return waitChoice(); };
    // концерт — сразу отсчёт и выступление; показ уже был в этом уроке — сразу репетиция, а репетиция уже пройдена — сразу выступление
    let next = concert ? 'perform' : !wasSeen(app, seenKey('watch', null)) ? 'watch' : rehearsed ? 'perform' : 'rehearse';
    while (ui.alive() && !over && next !== 'finish' && next !== 'stop') {
      if (!result.hidden) closeResult('stop');
      stopReq = false; pending = null;
      if (next === 'watch') {
        // 1. Смотри: приложение играет партию со щелчками (на нижней ступени, как будет первое выступление), микрофон глух
        tempo = ladder[0];
        setPhase('watch');
        if (showAsked) { showAsked = false; await say(step.prompt, 'explain'); if (!ui.alive() || over) break; } // «👀 Покажи»: сначала объяснение шага
        await say(common.perf.watch);
        markSeen(app, seenKey('watch', null));
        if (!ui.alive() || over) break;
        setRunning(true);
        await perfPass('watch');
        setRunning(false);
        if (gate) await gate;
        next = pending ?? 'rehearse';
        continue;
      }
      if (next === 'rehearse') {
        // 2. Репетиция: «Жду» на всю пьесу; «Выступление» — после одного полного прохода; «Ещё раз» — всегда
        setPhase('rehearse');
        if (!saidRehearse) { saidRehearse = true; markSeen(app, seenKey('rehsay', null)); await say(common.perf.rehearse); if (!ui.alive() || over) break; }
        setRunning(true);
        const out = await waitPass({ bars: step.bars, countInBars: 1 });
        setRunning(false);
        if (out !== 'done') { next = await afterStop(); continue; }
        const first = !rehearsed;
        rehearsed = tried = true; markSeen(app, seenKey('reh'));
        speak([first ? common.perf.ready : pick(common.praise)], 'celebrate');
        next = await waitChoice();
        continue;
      }
      if (next === 'green') {
        // зелёный путь: те же такты на зелёном уровне, своя лесенка от зелёного темпа, сразу отсчёт и выступление
        level = 'green'; greenPath = true;
        fullSong = isFullSong(song, level, step.bars);
        if (!step.finger) fingerSpec = defaultFinger(timeline(song, level, { bars: step.bars }).events);
        ladder = tempoLadder(startTempo(baseTempo({}, song, level), settingsNow()));
        idx = 0; failStreak = 0; rehearsed = true;
        if (hintFrets(song, level) !== sceneFrets) buildScene(); // на зелёном уровне ладов может не быть
        await say(common.perf.green, 'celebrate');
        if (!ui.alive() || over) break;
        next = 'perform';
        continue;
      }
      if (next !== 'perform') { next = 'stop'; break; } // неизвестный выбор — не крутимся впустую
      // 3. Выступление на ступени idx: отсчёт, метроном, строгая оценка
      tempo = ladder[idx];
      setPhase('perform', tempo);
      setRunning(true);
      // запись выступления для альбома: с отсчёта до конца прогона; без микрофона рекордер просто ничего не делает
      // уход со шага посреди выступления гасит запись сам (ui.onCancel внутри startPerfTake)
      const recorder = startPerfTake({ source: canJudge() ? getStream(app) : null, onCancel: ui.onCancel });
      const out = await perfPass('perform', { judged: canJudge() });
      setRunning(false);
      const take = await recorder.finish(!out.aborted && Boolean(out.verdict));
      if (out.aborted) { next = await afterStop(); continue; }
      if (!out.verdict) { // без микрофона звёзд нет: в уроке порог не пройти (кнопка микрофона, пропуск — у папы)
        say(common.song.noMic);
        if (concert) showNext(); // концерт без порога: «Дальше» — после первого выступления
        const c = await Promise.race([showNoStars(false, gated), finished]);
        next = c === 'again' ? 'perform' : c === 'next' ? 'finish' : 'stop';
        continue;
      }
      const v = out.verdict;
      rec = stepBest(rec, { accuracy: v.accuracy, stars: v.stars, tempo: out.tempo });
      const passed = v.stars >= 2;
      failStreak = passed ? 0 : failStreak + 1;
      const lad = nextLadderStep(ladder, idx, v.stars);
      const opts = perfOptions({ failStreak, level, hasGreen: greenOk, canSlower: idx > 0 });
      // прогресс: тренировка — её рекорд и кепки; урок — рекорд песни (как «Сам») и день в копилку
      let newRecord = false, granted = [];
      if (training) {
        app.progress.update((s) => {
          const r = recordTraining(s, training, { stars: v.stars, accuracy: v.accuracy, tempo: out.tempo, dateISO: app.today() });
          const g = grantTrainingCaps(r.state);
          newRecord = r.newRecord; granted = g.granted;
          return g.state;
        });
      } else {
        app.progress.update((s) => addDay(applySongResult(s, { songId: song.id, level, solo: true, fullSong, verdict: v, tempo: out.tempo }, recordSong), app.today()));
      }
      if (gated && perfNextAllowed({ inTraining: false, concert: concert || strums, stars: v.stars, tempo: out.tempo })) showNext(); // порог пройден (концерт — без порога)
      const lines = [passed ? (lad.offerFaster ? common.perf.faster : common.perf.pass) : opts.advice ? common.perf.slow : pick(common.almost)];
      const albumNow = app.album ?? sharedAlbum;
      const takeRes = perfTakeAction({ aborted: false, stars: v.stars, take }) === 'save'
        ? await saveTake(albumNow, { take, title: song.title, lessonId: ui.lesson?.id ?? '', dateISO: app.today(), stars: v.stars, level, tempo: out.tempo })
        : v.stars >= 2 && recorder.ok ? { error: 'fail' } : null; // удачное выступление, а запись не вышла — скажем тихо
      const inRhythm = rhythmBonus(v, out.msPerBeat);
      if (inRhythm && common.perf.rhythm) lines.push(common.perf.rhythm);
      if (newRecord) lines.push(common.perf.record);
      if (granted.length) { lines.push(common.capNew); app.audio.synth?.chime?.('star'); }
      speak(lines, passed || granted.length ? 'celebrate' : 'oops');
      const choice = await Promise.race([showPerfResult(v, { tempo: out.tempo, windowMs: out.windowMs, offerFaster: lad.offerFaster, opts, cap: granted[granted.length - 1], inRhythm, take: takeRes, albumNow }), finished]);
      if (choice === 'faster') idx = lad.idx;
      else if (choice === 'slower') { idx = slowerStep(ladder, idx); failStreak = 0; }
      else if (choice === 'rehearse') failStreak = 0;
      next = choice === 'next' ? 'finish' : choice === 'stop' ? 'stop' : ['rehearse', 'green'].includes(choice) ? choice : 'perform';
    }
    if (!ui.alive()) return { score: null };
    transport?.stop(); cancelAnimationFrame(raf); speaker.cancel();
    return stepResult();
  }
}

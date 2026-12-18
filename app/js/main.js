// Точка входа: собирает объект app и открывает стартовый экран.
import { makeProgress } from './store/app-progress.js';
import { loadSong } from './core/song.js';
import { getAudioContext, getMaster } from './audio/context.js';
import { createPlaylog } from './audio/playlog.js';
import { createSynth } from './audio/synth.js';
import { createVoice } from './audio/voice.js';
import { createMic } from './audio/mic.js';
import { createAecStore } from './store/aec-store.js';
import { createFakeMic, bindDevKeys } from './audio/fake-mic.js';
import { createAkkordiy } from './ui/akkordiy.js';
import { initScreens, showScreen } from './ui/screens.js';
import { registerHome } from './ui/home.js';
import { registerMap } from './ui/map.js';
import { registerDad } from './ui/dad.js';
import { registerNamePlanet } from './ui/name-planet.js';
import { registerLesson } from './ui/lesson-player.js';
import { registerTuner } from './ui/tuner.js';
import { registerGramota } from './ui/gramota.js';
import { registerAlbum } from './ui/album.js';
import { registerSongs } from './ui/songs.js';
import { registerTrainings } from './ui/trainings.js';
import { validateTrainings } from './core/lesson.js';
import { registerSoundcheck } from './ui/soundcheck.js';
import { registerSongbook } from './ui/songbook.js';
import { registerFuel } from './ui/fuel.js';
import { registerRhythmHall } from './ui/rhythm-hall.js';
import { explain } from './ui/explain.js';
import { createBand } from './audio/band.js';
import { registerCabin } from './ui/cabin.js';
import { hotkeys } from './ui/hotkeys.js';
import { createNudge } from './ui/nudge.js';
import { buildTermMatcher } from './core/terms.js';
import { installMicDebug } from './ui/mic-debug.js';
import { keepAwake } from './ui/wake-lock.js';

const params = new URLSearchParams(location.search);
const dev = params.has('dev') && params.get('dev') !== '0';
const silent = params.get('silent') === '1';
globalThis.__akkSlowDemo = dev && params.get('slowDemo') === '1'; // только для проверок, вне dev не работает

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Не загрузилось: ${url} (${r.status})`);
  return r.json();
}

function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function boot() {
  const store = makeProgress();
  const ctx = getAudioContext();
  // Весь звук приложения — через мастер-шину: она же опора подавителя эха микрофона (mic.js, ворклет «aec»).
  const master = getMaster(ctx);
  const playlog = createPlaylog(); // ноты приложения: их высота в микрофоне — не игра ребёнка
  const synth = createSynth(ctx, { output: master, playlog });
  const voice = createVoice({ ctx, output: master });
  const band = createBand({ ctx, synth, playlog, getJson, getBytes: async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Не загрузилось: ${url} (${r.status})`); return r.arrayBuffer(); } });
  // Подавление эха включено (обновление 13.12, раунд 2 проверен). false — путь «наушники»: сырой микрофон без фильтра и его гейтов.
  const AEC_ON = true;
  const mic = dev ? createFakeMic() : createMic(ctx, {
    reference: master.ref, playlog, headphones: () => !AEC_ON || store.get().settings.headphones === true,
    // фильтр эха между запусками (IndexedDB) и стартовая задержка из последней проверки звука
    aecStore: createAecStore(), aecSeed: () => store.get().settings.aec,
    inputId: () => store.get().settings.inputId, // вход, выбранный папой (звуковая карта); смена — после перезапуска
  });
  hotkeys.install(); // раньше fake-mic: клавиша, занятая кнопкой, не должна ещё и «хлопать»
  if (dev) bindDevKeys(mic, window);

  const applyVolume = () => {
    voice.setVolume(silent ? 0 : store.get().settings.voiceVolume);
    // музыка (струны, оркестр, щелчки) была на ~12 дБ тише голоса: база 2,0 (+8 дБ к прежним 0,8), папа подстраивает «Громкостью музыки»
    synth.setMasterGain(silent ? 0 : 2.0 * (store.get().settings.musicVolume ?? 1));
  };
  applyVolume();

  const [planets, common, terms] = await Promise.all([getJson('content/planets.json'), getJson('content/common.json'), getJson('content/terms.json').catch(() => [])]);
  // тренировки: нет файла или он сломан — пустой список, экран покажет дружелюбную заглушку
  const trainings = await getJson('content/trainings.json').then((d) => {
    const errs = validateTrainings(d);
    if (errs.length) { console.warn('trainings.json отклонён', errs); return { trainings: [] }; }
    return d;
  }).catch(() => ({ trainings: [] }));
  const ship = await getJson('content/ship.json').catch(() => ({ parts: [], decor: [] })); // детали корабля и вещи каюты
  const rhythms = await getJson('content/rhythms.json').catch(() => ({ kid: [], dad: [] })); // уровни Репетиционной
  const cache = new Map();
  const cached = (key, make) => {
    if (!cache.has(key)) cache.set(key, make().catch((e) => { cache.delete(key); throw e; }));
    return cache.get(key);
  };

  const app = {
    aecOn: AEC_ON,
    progress: store,
    content: {
      planets,
      common,
      terms,
      trainings,
      rhythms,
      ship,
      lesson: (id) => cached(`l:${id}`, () => getJson(`content/lessons/${id}.json`)),
      song: (id) => cached(`s:${id}`, () => getJson(`content/songs/${id}.json`).then(loadSong)),
    },
    audio: { ctx, synth, band, master, ref: master.ref, playlog },
    voice,
    mic,
    akkordiy: null,
    dev,
    bandAll: dev && params.get('band') === 'all', // проверка: играют все музыканты
    silent,
    applyVolume,
    today: () => todayISO(),
  };
  app.akkordiy = createAkkordiy(document.getElementById('akk'), voice, {
    matcher: buildTermMatcher(terms),
    onTerm: (t) => explain(t, { app }),
    termsOn: () => store.get().settings.explainTaps !== false,
  });

  app.akkordiy.wear(store.get().look?.cap ?? null);
  initScreens(document.getElementById('app'), app);
  createNudge({ root: document.body }); // 5 с без касаний — пальчик над главной кнопкой экрана
  registerHome();
  registerCabin();
  registerMap();
  registerDad();
  registerNamePlanet();
  registerLesson();
  registerTuner();
  registerGramota();
  registerAlbum();
  registerSongs();
  registerTrainings();
  registerSoundcheck();
  registerSongbook();
  registerFuel();
  registerRhythmHall();
  globalThis.app = app; // для отладки и проверок в консоли
  keepAwake(); // экран не гаснет во время занятия (15 мин без касаний — отпускаем)
  installMicDebug(app); // ?mic=1 — живая панель микрофона поверх игры (для папы при проблемах со звуком)
  // Только для разработки: ?dev=1&lesson=T1[&step=3] открывает урок сразу, без стартового экрана.
  const devLesson = dev ? params.get('lesson') : null;
  // ?dev=1&screen=soundcheck[&demo=good|bad] открывает экран сразу (проверка звука; с silent=1 — без звука).
  const devScreen = dev ? params.get('screen') : null;
  if (devLesson) await showScreen('lesson', { lessonId: devLesson, step: Number(params.get('step')) || 0 });
  else if (devScreen) await showScreen(devScreen, { demo: params.get('demo') || undefined });
  else if (params.has('share')) { // «Поделиться → Аккордий»: файлы уже во входящих (sw.js), песенник — за папиным замком
    history.replaceState(null, '', location.pathname); // перезагрузка не откроет песенник снова
    app.voice.load?.().catch?.(() => {});
    await showScreen('songbook', { share: params.get('share') === '1' });
  } else await showScreen('start');
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('app').textContent = 'Не получилось запустить корабль. Обновите страницу.';
});

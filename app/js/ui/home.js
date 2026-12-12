// Стартовый экран и «кабина» (home).
import { h, registerScreen, showScreen } from './screens.js';
import { unlockAudio } from '../audio/context.js';
import { akkordiyLevel, nextLesson, daysWithGuitar, TRAINING_CAPS } from '../store/progress.js';
import { dayBadge } from './trainings-logic.js';
import { startDay } from './trainings.js';
import { installPersistOnGesture } from '../store/persist.js';

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function startScreen(el, params, app) {
  app.akkordiy.pose('wave');
  let going = false;
  const go = async () => {
    if (going) return;
    going = true;
    // всё по жесту ребёнка, но ничего не блокирует вход
    unlockAudio();
    // на планшете — сразу на весь экран (по жесту; на компьютере с мышью не трогаем)
    try { if (matchMedia('(pointer: coarse)').matches && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {}); } catch { /* ignore */ }
    Promise.resolve(app.mic.start()).catch((e) => console.warn('mic', e));
    // голос не должен подвесить старт: ждём манифест не дольше 2 секунд
    try {
      await Promise.race([app.voice.load(), new Promise((r) => setTimeout(r, 2000))]);
    } catch (e) { console.warn('voice', e); }
    showScreen('home', { greet: true });
  };
  el.append(
    h('div', { class: 'start-title' },
      h('div', { class: 'logo' }, 'Космический экипаж'),
      h('div', { class: 'logo logo-big' }, 'Аккордия')),
    h('button', { class: 'btn btn-gold btn-huge start-btn', onclick: go }, '🚀 Взлетаем!'),
  );
}

function shelf(app, st) {
  const earned = new Set(st.rewards);
  const caps = app.content.planets.planets.map((p) => p.reward).filter(Boolean);
  for (const id of st.rewards) if (!caps.some((c) => c.id === id)) caps.push({ id, label: TRAINING_CAPS.find((c) => c[1] === id)?.[2] ?? id }); // кепки за звёзды тренировок: подпись из TRAINING_CAPS
  return h('div', { class: 'panel shelf' },
    h('div', { class: 'panel-title' }, 'Мои кепки'),
    h('div', { class: 'shelf-row' }, caps.map((c) => {
      const got = earned.has(c.id);
      const img = h('img', { src: `assets/caps/${c.id}.webp`, alt: '', draggable: 'false' });
      const slot = h('div', { class: `cap ${got ? 'got' : 'locked'}`, title: c.label },
        h('div', { class: 'cap-pic' }, img),
        h('div', { class: 'cap-label' }, c.label));
      img.addEventListener('error', () => { img.replaceWith(h('span', { class: 'cap-emoji' }, '🧢')); });
      return slot;
    })));
}

function homeScreen(el, params, app) {
  const st = app.progress.get();
  const order = app.content.planets.order;
  const lv = akkordiyLevel(st.xp);
  const next = nextLesson(st, order);
  app.akkordiy.pose('wave');

  const buttons = [];
  if (st.current) {
    buttons.push(h('button', {
      class: 'btn btn-gold btn-huge',
      onclick: () => showScreen('lesson', { lessonId: st.current.lessonId, step: st.current.step }),
    }, '▶️ Продолжить полёт'));
  }
  buttons.push(h('button', {
    class: `btn ${st.current ? 'btn-teal' : 'btn-gold btn-huge'}`,
    onclick: () => {
      if (!next) {
        app.akkordiy.pose('celebrate');
        app.akkordiy.say(app.content.common.allDone);
        return;
      }
      showScreen('lesson', { lessonId: next });
    },
  }, '🚀 Полёт дня'));

  el.append(
    h('div', { class: 'home-top' },
      h('div', { class: 'panel plate' },
        h('div', { class: 'plate-title' }, `Уровень ${lv.level}`),
        h('div', { class: 'bar', title: `${lv.into} из ${lv.need}` }, h('div', { class: 'bar-fill', style: { width: `${lv.into}%` } })),
        h('div', { class: 'plate-sub' }, `${lv.into} / ${lv.need} ✨`)),
      h('div', { class: 'panel plate' },
        h('div', { class: 'plate-title day-badge' }, dayBadge(daysWithGuitar(st)))),
      h('button', { class: 'btn btn-ghost dad-btn', 'aria-label': 'Папа', onclick: () => showScreen('dad') }, '👨 Папа')),
    h('div', { class: 'home-main' },
      h('div', { class: 'home-buttons' },
        ...buttons,
        h('div', { class: 'row3 row-train' },
          h('button', { class: 'btn btn-gold', onclick: () => showScreen('trainings') }, h('span', { class: 'ico' }, '🎯'), 'Тренировки'),
          h('button', { class: 'btn btn-gold', onclick: () => startDay(app) }, h('span', { class: 'ico' }, '⭐'), 'Тренировка дня')),
        h('div', { class: 'row3' },
          h('button', { class: 'btn btn-teal', onclick: () => showScreen('map') }, h('span', { class: 'ico' }, '🗺'), 'Карта'),
          h('button', { class: 'btn btn-teal', onclick: () => showScreen('songs') }, h('span', { class: 'ico' }, '🎵'), 'Мои песни'),
          h('button', { class: 'btn btn-teal', onclick: () => showScreen('album') }, h('span', { class: 'ico' }, '📼'), 'Альбом')),
        h('div', { class: 'row3' },
          h('button', { class: 'btn btn-teal', onclick: () => showScreen('tuner') }, h('span', { class: 'ico' }, '🎸'), 'Тюнер'),
          h('button', { class: 'btn btn-teal', onclick: () => showScreen('gramota') }, h('span', { class: 'ico' }, '📖'), 'Грамота'))),
      shelf(app, st)),
  );

  if (params.greet) app.akkordiy.say(st.current ? app.content.common.homeContinue : pick(app.content.common.home));
}

export function registerHome() {
  installPersistOnGesture(); // первое касание: просим постоянное хранилище (прогресс и записи не сотрёт Chrome)
  registerScreen('start', { mount: startScreen });
  registerScreen('home', { mount: homeScreen });
}

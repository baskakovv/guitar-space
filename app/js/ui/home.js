// Стартовый экран и корабль (home): комнаты — в rooms.js.
import { h, registerScreen, showScreen } from './screens.js';
import { unlockAudio } from '../audio/context.js';
import { roomScreen } from './rooms.js';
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
    showScreen('home', { greet: true, room: 'bridge' });
  };
  el.append(
    h('div', { class: 'start-title' },
      h('div', { class: 'logo' }, 'Космический экипаж'),
      h('div', { class: 'logo logo-big' }, 'Аккордия')),
    h('button', { class: 'btn btn-gold btn-huge start-btn', 'data-main': true, onclick: go }, '🚀 Взлетаем!'),
  );
}

let leave = null;
function homeScreen(el, params, app) {
  leave = roomScreen(el, params, app, { startDay });
  if (params.greet) app.akkordiy.say(app.progress.get().current ? app.content.common.homeContinue : pick(app.content.common.home));
}

export function registerHome() {
  installPersistOnGesture(); // первое касание: просим постоянное хранилище (прогресс и записи не сотрёт Chrome)
  registerScreen('start', { mount: startScreen });
  registerScreen('home', { mount: homeScreen, unmount() { leave?.(); leave = null; } });
}

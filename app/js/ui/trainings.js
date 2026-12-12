// Экран «Тренировки»: карточки со звёздами и рекордами, «⭐ Тренировка дня», «🎙 Записать» на трёх звёздах.
// Тренировка — inline-урок плеера (как «Мои песни»); итог пишет шаг song или плеер по окончании (см. lesson-player: inlineScreen).
import { h, registerScreen, showScreen } from './screens.js';
import { trainingCards, trainingParams, dayParams, recordParams, pinDay } from './trainings-logic.js';

const list = (app) => app.content.trainings?.trainings ?? [];

/** Запустить «Тренировку дня»; без открытых тренировок — открыть экран с пояснением. */
export function startDay(app) {
  pinDay(app, list(app));
  const p = dayParams(app.progress.get(), list(app), app.today());
  return p ? showScreen('lesson', p) : showScreen('trainings');
}

function trainingsScreen(el, params, app) {
  const T = app.content.common.train;
  const say = (line) => { if (!app.silent) app.akkordiy.say(line); };
  app.akkordiy.pose('explain');
  const trainings = list(app);
  pinDay(app, trainings);
  const state = app.progress.get();
  const cards = trainingCards(state, trainings);
  const byId = new Map(trainings.map((t) => [t.id, t]));
  const day = dayParams(state, trainings, app.today());

  const body = h('div', { class: 'my-body' });
  el.append(
    h('div', { class: 'topbar gr-top' },
      h('button', { class: 'btn btn-ghost my-back', onclick: () => showScreen('home') }, '◀ Домой'),
      h('div', { class: 'al-head' }, '🎯 Тренировки')),
    h('div', { class: 'my' }, body));

  if (!cards.length) {
    body.append(h('div', { class: 'al-empty my-empty' }, h('div', { class: 'al-ico' }, '🎯'), 'Тренировки скоро появятся. Пока лети по урокам!'));
  } else {
    const dayCard = h('button', {
      class: `tr-day${day ? '' : ' off'}`, 'data-day': '1',
      onclick: () => (day ? showScreen('lesson', day) : say(T.locked)),
    }, h('span', { class: 'tr-day-ico' }, '⭐'),
    h('span', { class: 'tr-day-text' }, h('b', {}, 'Тренировка дня'),
      h('span', { class: 'tr-day-list' }, day ? day.day.map((id) => byId.get(id).title).join(' · ') : 'Откроется после урока')));
    const grid = h('div', { class: 'my-grid' }, ...cards.map((c) => {
      const t = byId.get(c.id);
      const main = h('button', {
        class: `tr-main${c.open ? '' : ' off'}`, 'aria-label': c.title,
        onclick: () => (c.open ? showScreen('lesson', trainingParams(t)) : say(T.locked)),
      }, h('span', { class: 'tr-ico' }, c.open ? c.icon : '🔒'),
      h('span', { class: 'tr-title' }, c.title),
      c.open ? h('span', { class: 'tr-stars' }, c.starsText) : h('span', { class: 'tr-lock' }, c.lock),
      c.open && c.record ? h('span', { class: 'tr-rec' }, c.record) : null);
      const rec = c.canRecord
        ? h('button', { class: 'btn btn-teal tr-recbtn', 'data-rec': c.id, onclick: () => showScreen('lesson', recordParams(t, T.record)) }, '🎙 Записать')
        : null;
      return h('div', { class: 'tr-card', 'data-training': c.id }, main, rec);
    }));
    body.append(h('div', { class: 'tr-wrap' }, dayCard, grid));
  }

  if (params.dayDone) { app.audio?.synth?.chime?.('success'); say(T.dayDone); }
  else if (params.capNew) { app.audio?.synth?.chime?.('star'); say(app.content.common.capNew); }
}

export function registerTrainings() {
  registerScreen('trainings', { mount: trainingsScreen });
}

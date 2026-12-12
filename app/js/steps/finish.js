// Шаг finish: звёзды летят в копилку, Аккордий спрашивает «Что понравилось?».
import { h } from '../ui/screens.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOODS = [['🤩', 'Очень'], ['😊', 'Хорошо'], ['😐', 'Так себе']];

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const stars = ui.info.stars();
  ui.pose('celebrate');

  const jar = h('div', { class: 'fin-jar' }, h('div', { class: 'fin-jar-pic' }, '🫙'), h('div', { class: 'fin-jar-cap' }, 'Копилка'));
  const slots = [1, 2, 3].map((k) => h('div', { class: `fin-star ${k <= stars ? 'got' : 'empty'}` }, k <= stars ? '⭐' : '☆'));
  const row = h('div', { class: 'fin-row' }, slots);
  const ask = h('div', { class: 'fin-ask', hidden: true });
  stage.append(h('div', { class: 'fin-wrap' }, h('div', { class: 'fin-top' }, row, jar), ask));

  app.audio.synth.chime('star');
  const sf = ui.say(pick(common.finish), 'celebrate');
  await sleep(app.silent ? 300 : 900);
  if (!ui.alive()) return { score: null };

  // звёзды летят в копилку одна за другой
  const jb = jar.querySelector('.fin-jar-pic').getBoundingClientRect();
  let flown = 0;
  for (const el of slots.filter((e) => e.classList.contains('got'))) {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--dx', `${jb.left + jb.width / 2 - (r.left + r.width / 2)}px`);
    el.style.setProperty('--dy', `${jb.top + jb.height / 2 - (r.top + r.height / 2)}px`);
    el.classList.add('fly');
    await sleep(520);
    if (!ui.alive()) return { score: null };
    flown++;
    jar.querySelector('.fin-jar-pic').append(h('span', { class: 'fin-jar-star', style: { left: `${10 + flown * 22}%` } }, '⭐'));
    jar.classList.remove('bump'); void jar.offsetWidth; jar.classList.add('bump');
    jar.querySelector('.fin-jar-cap').textContent = `Копилка +${flown} ⭐`;
    app.audio.synth.chime('success');
  }

  await sf;
  if (!ui.alive()) return { score: null };

  // «Что понравилось?»
  ask.hidden = false;
  ask.append(h('div', { class: 'fin-q' }, common.finishAsk.text),
    h('div', { class: 'fin-moods' }, MOODS.map(([e, label]) => {
      const b = h('button', { class: 'fin-mood', 'aria-label': label }, e);
      b.addEventListener('click', async () => {
        if (!ui.alive() || ask.classList.contains('answered')) return;
        ask.classList.add('answered');
        b.classList.add('sel');
        await ui.say(common.finishThanks, 'celebrate');
      });
      return b;
    })));
  await ui.say(common.finishAsk, 'celebrate');
  await ui.setNext('🗺️ На карту');
  return { score: null };
}

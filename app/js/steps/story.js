// Шаг story: новости сюжета. Герои говорят по очереди, каждый своим голосом; касание листает дальше.
import { h } from '../ui/screens.js';
import { HEROES, heroSrc, playPhrase } from '../core/heroes.js';

const READ_MS = 700, LETTER_MS = 45, PHRASE_MS = 2600; // без голоса кадр держится, чтобы папа успел прочитать вслух
const readMs = (text) => READ_MS + text.length * LETTER_MS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function run(stage, step, app, ui) {
  ui.layout('wide');
  app.akkordiy.hide(); // на сцене он нарисован вместе со всеми
  ui.onCancel(() => app.akkordiy.show());
  const cast = { left: null, right: null }; // кто где стоит: говорящий яркий, прошлый — в тени
  const pic = { left: h('img', { class: 'st-hero st-left', alt: '', draggable: 'false' }), right: h('img', { class: 'st-hero st-right', alt: '', draggable: 'false' }) };
  for (const i of Object.values(pic)) { i.hidden = true; i.addEventListener('error', () => { i.hidden = true; }); }
  const name = h('div', { class: 'st-name' }), text = h('div', { class: 'st-text' }), dots = step.frames.map(() => h('i'));
  const painted = /\/story-/.test(step.bg ?? ''); // на картинке сюжета герои уже нарисованы: отдельно стоит только Аккордий
  const scene = h('div', { class: `st${painted ? ' st-pic' : ''}`, role: 'button', 'aria-label': 'Дальше' }, pic.left, pic.right, h('div', { class: 'st-bubble' }, name, text), h('div', { class: 'st-dots' }, dots));
  if (step.bg) scene.style.backgroundImage = `url(${step.bg})`;
  stage.append(scene);

  let skip = null, shown = 0;
  scene.addEventListener('click', () => { if (performance.now() - shown > 250) skip?.(); }); // двойное касание — не два кадра

  for (const [i, f] of step.frames.entries()) {
    const side = f.who === 'akk' ? 'left' : cast.left === f.who ? 'left' : 'right';
    cast[side] = f.who;
    if (!painted || f.who === 'akk') { pic[side].hidden = false; pic[side].src = heroSrc(f.who, f.pose); }
    for (const s of ['left', 'right']) pic[s].classList.toggle('st-dim', s !== side);
    scene.dataset.who = f.who; scene.dataset.side = side;
    name.textContent = HEROES[f.who].name; text.textContent = f.text;
    dots.forEach((d, k) => { d.className = k <= i ? 'on' : ''; });
    shown = i ? performance.now() : -Infinity;
    const tapped = new Promise((r) => { skip = () => r(true); });
    const spoken = app.silent ? sleep(Math.min(900, readMs(f.text))) : Promise.all([app.voice.say(f), sleep(readMs(f.text))]);
    let cut = await Promise.race([tapped, spoken.then(() => false)]);
    if (!ui.alive()) return { score: null };
    if (!cut && f.pose === 'play' && (await playPhrase(f.who, app.audio, { alive: ui.alive }))) cut = await Promise.race([tapped, sleep(app.silent ? 300 : PHRASE_MS).then(() => false)]);
    if (!ui.alive()) return { score: null };
    if (cut) { app.voice.stop(); app.audio.synth.cancel?.(); }
  }
  skip = null;
  await ui.setNext();
  return { score: null };
}

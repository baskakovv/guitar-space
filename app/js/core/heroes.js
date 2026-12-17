// Герои истории: музыканты пропавшего оркестра, кот Аккордий и озорная Тишина. Отсылка — сказка братьев Гримм; образы свои.
// Ключ музыканта совпадает с его инструментом в оркестре (core/band.js), голос — с ключом в tools/voices.json.
const PLAYER = ['wave', 'play', 'celebrate'];
export const HEROES = {
  akk: { name: 'Аккордий', poses: ['wave', 'explain', 'guitar', 'celebrate', 'oops', 'think'] },
  drums: { name: 'Тактик', role: 'барабаны', poses: PLAYER },
  violin: { name: 'Смычок', role: 'скрипка', poses: PLAYER },
  bass: { name: 'Басик', role: 'контрабас', poses: PLAYER },
  keys: { name: 'Клавиша', role: 'клавиши', poses: PLAYER },
  hush: { name: 'Тишина', poses: ['sneak', 'listen', 'smile'] },
};
export const heroSrc = (who, pose) => (who === 'akk' ? `assets/akkordiy/${pose}.webp` : `assets/heroes/${who}-${pose}.webp`);

const hits = (s) => s.map(([beat, hit, gain = 0.4]) => ({ beat, hit, dur: 0.5, gain }));
const tune = (gain, s) => s.map(([beat, midi, dur]) => ({ beat, midi, dur, gain }));
/** Что музыкант играет, когда его нажали или когда он представляется: две четверти такта по 4/4, доли — четверти. */
export const PHRASES = {
  drums: hits([[0, 'kick', 0.5], [0.5, 'hat', 0.15], [1, 'snare'], [1.5, 'hat', 0.15], [2, 'kick', 0.5], [2.5, 'kick', 0.4], [3, 'snare'], [3.5, 'snare', 0.25], [4, 'crash', 0.35], [4, 'kick', 0.5]]),
  violin: tune(0.5, [[0, 72, 1], [1, 76, 1], [2, 79, 1.5], [3.5, 77, 0.5], [4, 76, 2]]),
  bass: tune(0.9, [[0, 36, 0.9], [1, 43, 0.9], [2, 45, 0.9], [3, 43, 0.9], [4, 36, 2]]),
  keys: tune(0.5, [[0, 72, 0.5], [0.5, 76, 0.5], [1, 79, 0.5], [1.5, 84, 0.5], [2, 79, 0.5], [2.5, 76, 0.5], [3, 72, 2], [3, 76, 2], [3, 79, 2]]),
};

/** Сыграть фразу музыканта. Запись ещё не загрузилась — подождём; не загрузилась вовсе — false. */
export async function playPhrase(who, audio, { tempo = 132, alive = () => true } = {}) {
  if (!PHRASES[who] || !audio?.band) return false;
  await audio.band.load([who]);
  if (!alive() || !audio.band.has(who)) return false;
  const t0 = audio.ctx.currentTime + 0.05, q = 60 / tempo;
  for (const n of PHRASES[who]) audio.band.play({ inst: who, hit: n.hit ?? null, midi: n.midi, when: t0 + n.beat * q, dur: n.dur * q, gain: n.gain });
  return true;
}

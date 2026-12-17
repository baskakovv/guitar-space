// Топливо: перед новым уроком ребёнок играет знакомое. Чистая логика; экран — ui/fuel.js, бак хранит store/progress.js.
import { skillId, weakest } from './skills.js';

const NEED = [150, 300, 480]; // секунд игры: первый, второй, третий и следующие новые уроки дня
const FREE_LESSONS = 3;       // в самом начале повторять ещё нечего
export const FUEL_STEP_MAX = 120;
const OPEN = ['1-0', '2-0', '3-0', '4-0', '5-0', '6-0'];

export function fuelNeed(s, dateISO) {
  const done = Object.values(s.done ?? {});
  if (done.length < FREE_LESSONS) return 0;
  return NEED[Math.min(NEED.length - 1, done.filter((d) => d.first === dateISO).length)];
}

/** Нужна ли заправка перед этим уроком. Повтор, начатый урок и папин ключ — без неё. */
export function needsFuel(s, lessonId, dateISO) {
  if (s.settings?.unlockAll || s.done?.[lessonId] || s.current?.lessonId === lessonId) return false;
  return (s.fuel?.sec ?? 0) < fuelNeed(s, dateISO);
}

/** Сколько секунд засчитать за игру: с микрофоном нужна настоящая оценка, без него верим времени. */
export function creditSec({ score, elapsedSec, micOk }) {
  if (!(elapsedSec > 0) || (score == null && micOk)) return 0;
  return Math.min(FUEL_STEP_MAX, elapsedSec);
}

/** Навыки, которые показывает оценка всего шага (ноты во льду и метеоритах считаются поштучно в самих шагах). */
export function stepSkills(step) {
  if (step.type === 'song' && step.song) return [skillId.piece(step.song, step.level, step.bars ?? [0, 99])];
  if (step.type === 'echo') return (step.patterns ?? []).map(skillId.rhythm);
  if (step.type === 'rhythm') return [skillId.rhythm(step.pattern)];
  return [];
}

const songStars = (s, id) => Math.max(0, ...Object.values(s.songs?.[id] ?? {}).map((r) => r.stars ?? 0));

/**
 * Набор из 2–3 игр на пройденном. lessons — {id: урок}, берутся только пройденные. seed меняет порядок и песню:
 * чётный — любимая (больше звёзд), нечётный — кусочек, который выходит хуже.
 */
export function buildFuelRun(s, { lessons, dateISO, seed = 0, lines }) {
  const steps = Object.keys(s.done ?? {}).flatMap((id) => lessons[id]?.steps ?? []);
  if (!steps.length) return [];
  const skills = s.skills ?? {};
  const notes = [...new Set([...steps.filter((x) => x.type === 'melt').flatMap((x) => x.targets), ...OPEN])];
  const weakIds = new Set(weakest(skills, notes.map(skillId.note), dateISO, 4));
  const echoes = new Map(steps.filter((x) => x.type === 'echo' && x.input === 'string').flatMap((x) => x.patterns.map((p) => [skillId.rhythm(p), { ...x, patterns: [p] }])));
  const songs = new Map(steps.filter((x) => x.type === 'song' && x.perform && !x.concert).map((x) => [stepSkills(x)[0], x]));

  const games = [{ type: 'melt', targets: notes.filter((n) => weakIds.has(skillId.note(n))), rounds: 6, label: 'note', hints: 'fade', prompt: lines.melt }];
  const echoId = weakest(skills, [...echoes.keys()], dateISO, 1)[0];
  if (echoId) { const { input, string, tempo, patterns } = echoes.get(echoId); games.push({ type: 'echo', input, string, tempo, patterns, prompt: lines.echo }); }
  if (seed % 2) games.reverse();

  let song = null;
  if (seed % 2) song = songs.get(weakest(skills, [...songs.keys()], dateISO, 1)[0]);
  else for (const x of songs.values()) if (!song || songStars(s, x.song) >= songStars(s, song.song)) song = x; // при равенстве — выученная позже
  if (song) { const { id, text, dad, block, ...rest } = song; games.push({ ...rest, repeats: 1, prompt: lines.song }); }
  return games.map((g) => ({ block: 'game', ...g, _fuel: true }));
}

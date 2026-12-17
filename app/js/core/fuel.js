// Топливо: перед новым уроком ребёнок играет знакомое. Чистая логика; экран — ui/fuel.js, бак хранит store/progress.js.
import { skillId, weakest } from './skills.js';

const NEED = [150, 300, 480]; // секунд игры: первый, второй, третий и следующие новые уроки дня
const FREE_LESSONS = 3;       // в самом начале повторять ещё нечего
export const FUEL_STEP_MAX = 120;
const OPEN = ['1-0', '2-0', '3-0']; // толстые струны ребёнок знает по номерам, а не по именам — «вспомни сам» про них не спрашиваем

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
  const notes = [...new Set([...steps.filter((x) => ['melt', 'meteors'].includes(x.type)).flatMap((x) => x.targets), ...OPEN])].filter((sf) => /^[123]-/.test(sf));
  const weakIds = new Set(weakest(skills, notes.map(skillId.note), dateISO, 4));
  const echoes = new Map(steps.filter((x) => x.type === 'echo' && x.input === 'string').flatMap((x) => x.patterns.map((p) => [skillId.rhythm(p), { ...x, patterns: [p] }])));
  const songs = new Map(steps.filter((x) => x.type === 'song' && !x.concert && !x.listenOnly && x.practice !== 'wait').map((x) => [stepSkills(x)[0], x]));

  // первая игра — ноты: лёд, а когда метеориты уже знакомы — через раз они
  const targets = notes.filter((n) => weakIds.has(skillId.note(n))), met = steps.some((x) => x.type === 'meteors');
  const games = [met && seed % 2 ? { type: 'meteors', targets, rounds: 8, fallSec: 12, label: 'note', prompt: lines.meteors } : { type: 'melt', targets, rounds: 6, label: 'note', hints: 'fade', prompt: lines.melt }];
  // вторая — ритм или смена аккордов, по кругу из того, что уже проходили
  const rhythms = new Map(steps.filter((x) => x.type === 'rhythm').map((x) => [skillId.rhythm(x.pattern), x])), other = [];
  const echoId = weakest(skills, [...echoes.keys()], dateISO, 1)[0], rhythmId = weakest(skills, [...rhythms.keys()], dateISO, 1)[0];
  if (rhythmId) { const { pattern, meter, tempo } = rhythms.get(rhythmId); other.push({ type: 'rhythm', pattern, meter, tempo, ways: ['string'], string: 1, prompt: lines.rhythm }); }
  if (echoId) { const { input, string, tempo, patterns } = echoes.get(echoId); other.push({ type: 'echo', input, string, tempo, patterns, prompt: lines.echo }); }
  const change = steps.findLast((x) => x.type === 'chord' && x.parts.includes('change'));
  if (change) other.unshift({ type: 'chord', chords: change.chords, parts: ['change'], changes: 8, prompt: lines.chord });
  if (other.length) games.push(other[Math.floor(seed / 2) % other.length]);
  if (seed % 2) games.reverse();

  let song = null;
  const ids = [...songs.keys()].reverse(), best = Math.max(0, ...ids.map((id) => songStars(s, songs.get(id).song))); // новые раньше старых
  const liked = ids.filter((id) => songStars(s, songs.get(id).song) === best); // любимых несколько — по очереди, какую давно не играли
  if (ids.length) song = songs.get(weakest(skills, seed % 2 ? ids : liked, dateISO, 1)[0]);
  if (song) { const { id, text, dad, block, ...rest } = song; games.push({ ...rest, repeats: 1, prompt: lines.song }); }
  return games.map((g) => ({ block: 'game', ...g, _fuel: true }));
}

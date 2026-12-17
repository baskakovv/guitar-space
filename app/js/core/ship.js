// Корабль и каюта: что починено, что открыто, что нового. Всё считается из пройденных уроков — новое даёт только игра на гитаре.
import { planetDone, TRAINING_CAPS } from '../store/progress.js';

export const CARES = ['feed', 'wash', 'sleep'];
const doneCount = (s, lessons) => lessons.filter((id) => s.done?.[id]).length;

/** Сколько цвета вернулось планете: 0 — немая, 1 — ожила. Планеты без музыканта Тишина не трогала. */
export const planetColor = (s, planet) => (planet.musician ? doneCount(s, planet.lessons) / planet.lessons.length : 1);

/** Ремонт: уроки планет с музыкантами чинят двенадцать деталей, не больше одной за урок. */
export function shipParts(s, planets, parts) {
  const lessons = planets.planets.filter((p) => p.musician).flatMap((p) => p.lessons);
  const done = lessons.length ? Math.floor((doneCount(s, lessons) * parts.length) / lessons.length) : 0;
  return { done, total: parts.length, parts: parts.map((p, i) => ({ ...p, ok: i < done })), next: parts[done] ?? null };
}

/** Вещи каюты, открытые по общему числу пройденных уроков. */
export const decorOpen = (s, items) => { const n = Object.keys(s.done ?? {}).length; return new Set(items.filter((d) => n >= d.need).map((d) => d.id)); };

/** Все кепки: за планеты и за звёзды тренировок. */
export function capsOf(s, planets) {
  const all = [...planets.planets.map((p) => p.reward).filter(Boolean), ...TRAINING_CAPS.map(([, id, label]) => ({ id, label }))];
  return all.map(({ id, label }) => ({ id, label, got: s.rewards.includes(id) }));
}

/** Надеть кепку (null — снять). Незаработанную надеть нельзя. */
export const wearCap = (s, id) => (id !== null && !s.rewards.includes(id) ? s : { ...s, look: { ...s.look, cap: id } });

/** Поставить вещь на её место; второе касание убирает. */
export function toggleDecor(s, items, id) {
  const item = items.find((d) => d.id === id);
  if (!item || !decorOpen(s, items).has(id)) return s;
  const { [item.slot]: now, ...rest } = s.look.decor;
  return { ...s, look: { ...s.look, decor: now === id ? rest : { ...rest, [item.slot]: id } } };
}

export const careToday = (s, dateISO) => new Set(s.care?.day === dateISO ? s.care.done : []);
export function careDone(s, what, dateISO) {
  if (!CARES.includes(what)) return s;
  return { ...s, care: { day: dateISO, done: [...careToday(s, dateISO).add(what)] } };
}

/** Одна новость после урока: вернулся музыкант → починена деталь → новая вещь. Ничего нового — null. */
export function news(before, after, { planets, ship }) {
  const back = planets.planets.find((p) => p.musician && planetDone(after, p) && !planetDone(before, p));
  if (back) return { kind: 'musician', who: back.musician, planet: back.id };
  const was = shipParts(before, planets, ship.parts), now = shipParts(after, planets, ship.parts);
  if (now.done > was.done) return { kind: 'part', part: ship.parts[now.done - 1], done: now.done, total: now.total };
  const had = decorOpen(before, ship.decor), open = decorOpen(after, ship.decor), item = ship.decor.find((d) => open.has(d.id) && !had.has(d.id));
  return item ? { kind: 'decor', item } : null;
}

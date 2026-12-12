// Единый облик пальцев: цвет по ИМЕНИ пальца (одинаков на обеих руках), форма по руке.
// Правая рука — кружок с буквой, левая — скруглённый квадрат с цифрой, открытая струна — пустой кружок «0».
// Цвета не совпадают с цветами струн и нот (проверяет тест); если оттенок близок, решает форма с подписью.

const PINK = '#ff6fb5', TEAL = '#2cc7b0', LILAC = '#c9a8ff', SAND = '#e9c28a', GREEN = '#7fe08a';

const STYLES = {
  p: { hand: 'right', label: 'p', name: 'Большой', color: GREEN, shape: 'circle', emoji: '🐸' },
  i: { hand: 'right', label: 'i', name: 'Указательный', color: PINK, shape: 'circle', emoji: '👆' },
  m: { hand: 'right', label: 'm', name: 'Средний', color: TEAL, shape: 'circle', emoji: '✌️' },
  a: { hand: 'right', label: 'a', name: 'Безымянный', color: LILAC, shape: 'circle', emoji: '💍' },
  1: { hand: 'left', label: '1', name: 'Указательный', color: PINK, shape: 'square' },
  2: { hand: 'left', label: '2', name: 'Средний', color: TEAL, shape: 'square' },
  3: { hand: 'left', label: '3', name: 'Безымянный', color: LILAC, shape: 'square' },
  4: { hand: 'left', label: '4', name: 'Мизинец', color: SAND, shape: 'square' },
  0: { hand: 'open', label: '0', name: 'Открытая струна', color: '#ffffff', shape: 'ring' },
};

export const FINGER_KEYS = ['p', 'i', 'm', 'a', 1, 2, 3, 4, 0];
export const RIGHT_KEYS = ['p', 'i', 'm', 'a'];
export const LEFT_KEYS = [1, 2, 3, 4];

/** fingerStyle('p'|'i'|'m'|'a'|1..4|0) → {hand, label, name, color, shape, emoji?}. */
export function fingerStyle(key) {
  const st = STYLES[key];
  if (!st) throw new Error(`Нет такого пальца: ${key}`);
  return st;
}

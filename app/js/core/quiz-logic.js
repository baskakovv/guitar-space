// Викторина «Грамота»: чистая логика раундов и справочник допустимых вопросов/предметов.

/** Допустимые предметы по видам. */
export const QUIZ_ITEMS = {
  string: [1, 2, 3, 4, 5, 6],
  fingerRight: ['p', 'i', 'm', 'a'],
  fingerLeft: [1, 2, 3, 4],
  note: ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
};
const ASKS = { string: ['number', 'name', 'letter', 'animal'], fingerRight: ['letter', 'name'], fingerLeft: ['number', 'name'], note: ['name', 'letter'] };
const slot = (kind, hand) => (kind === 'finger' ? (hand === 'left' ? 'fingerLeft' : 'fingerRight') : kind);

/** Какие вопросы (ask) бывают у этого вида. Для finger рука по умолчанию — правая. */
export function quizAsks(kind, hand) { return ASKS[slot(kind, hand)] ?? []; }

/** Текст ошибки для kind/hand/items или null. */
export function quizItemError(kind, hand, items) {
  if (!['string', 'finger', 'note'].includes(kind)) return 'kind должен быть string|finger|note';
  if (!Array.isArray(items) || !items.length) return 'items: нужен непустой список';
  const ok = QUIZ_ITEMS[slot(kind, hand)];
  const bad = items.find(i => !ok.includes(i));
  return bad === undefined ? null : `item «${bad}» не подходит к ${kind}${kind === 'finger' ? `/${hand ?? 'right'}` : ''}`;
}

/** Реплика-вопрос из common.quiz. */
export const quizLine = (common, kind, ask, item) => common?.quiz?.[kind]?.[ask]?.[item];
/** Реплика «Это …» (название предмета) из common.quiz. */
export const quizIs = (common, kind, item) => common?.quiz?.[kind]?.is?.[item];

/** Короткая реплика при ошибке: «Это ре.» (что нажали) и «Ищем ля.» (что нужно). */
export const quizShort = (common, kind, ask, item) => common?.quiz?.[kind]?.short?.[ask]?.[item];
export const quizSeek = (common, kind, ask, item) => common?.quiz?.[kind]?.seek?.[ask]?.[item];

/**
 * createQuizLogic(items) → раунды по порядку items.
 * answer(v): верный ответ продвигает раунд; неверный нет. В счёт идёт только первая попытка.
 */
export function createQuizLogic(items) {
  let i = 0, wrong = 0, first = 0;
  const same = (a, b) => String(a) === String(b);
  return {
    total: () => items.length,
    index: () => i,
    current: () => (i < items.length ? items[i] : null),
    isDone: () => i >= items.length,
    attempts: () => wrong,
    firstTryCount: () => first,
    answer(v) {
      if (i >= items.length) return { correct: false, firstTry: false, done: true };
      if (!same(v, items[i])) { wrong++; return { correct: false, firstTry: false, done: false, picked: v }; }
      const firstTry = wrong === 0;
      if (firstTry) first++;
      wrong = 0; i++;
      return { correct: true, firstTry, done: i >= items.length };
    },
    score: () => (items.length ? first / items.length : 1),
  };
}

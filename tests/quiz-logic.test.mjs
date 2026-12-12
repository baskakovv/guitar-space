import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuizLogic, quizAsks, quizItemError, quizLine, quizIs, quizShort, quizSeek } from '../app/js/core/quiz-logic.js';

test('раунды идут по items, верный ответ продвигает', () => {
  const q = createQuizLogic([5, 2, 6]);
  assert.equal(q.total(), 3);
  assert.equal(q.current(), 5); assert.equal(q.index(), 0);
  assert.deepEqual(q.answer(5), { correct: true, firstTry: true, done: false });
  assert.equal(q.current(), 2);
  q.answer(2);
  assert.equal(q.current(), 6);
  assert.deepEqual(q.answer(6), { correct: true, firstTry: true, done: true });
  assert.equal(q.isDone(), true);
  assert.equal(q.current(), null);
});
test('неверный ответ не продвигает раунд, засчитывается только первая попытка', () => {
  const q = createQuizLogic(['C', 'D']);
  assert.deepEqual(q.answer('E'), { correct: false, firstTry: false, done: false, picked: 'E' });
  assert.equal(q.current(), 'C');
  assert.equal(q.attempts(), 1);
  assert.deepEqual(q.answer('C'), { correct: true, firstTry: false, done: false });
  assert.equal(q.current(), 'D');
  assert.equal(q.attempts(), 0);
  q.answer('D');
  assert.equal(q.firstTryCount(), 1);
  assert.equal(q.score(), 0.5);
});
test('ответ после конца ничего не делает; числа и строки сравниваются одинаково', () => {
  const q = createQuizLogic([3]);
  assert.equal(q.answer('3').correct, true);
  assert.equal(q.isDone(), true);
  assert.deepEqual(q.answer(3), { correct: false, firstTry: false, done: true });
  assert.equal(q.score(), 1);
});
test('счёт: все с первой попытки = 1, пустой список = 1', () => {
  const q = createQuizLogic(['p', 'i']);
  q.answer('p'); q.answer('i');
  assert.equal(q.score(), 1);
  assert.equal(createQuizLogic([]).score(), 1);
});

test('quizAsks и quizItemError: допустимые вопросы и предметы', () => {
  assert.deepEqual(quizAsks('string'), ['number', 'name', 'letter', 'animal']);
  assert.deepEqual(quizAsks('finger', 'right'), ['letter', 'name']);
  assert.deepEqual(quizAsks('finger', 'left'), ['number', 'name']);
  assert.deepEqual(quizAsks('note'), ['name', 'letter']);
  assert.equal(quizItemError('string', undefined, [1, 6]), null);
  assert.match(quizItemError('string', undefined, [7]), /item/);
  assert.equal(quizItemError('finger', 'right', ['p', 'a']), null);
  assert.match(quizItemError('finger', 'right', [1]), /item/);
  assert.equal(quizItemError('finger', 'left', [1, 4]), null);
  assert.match(quizItemError('finger', 'left', ['p']), /item/);
  assert.equal(quizItemError('note', undefined, ['C', 'B']), null);
  assert.match(quizItemError('note', undefined, ['H']), /item/);
  assert.match(quizItemError('note', undefined, []), /items/);
  assert.match(quizItemError('color', undefined, ['C']), /kind/);
});
test('quizLine / quizIs берут реплики из common.quiz', () => {
  const common = { quiz: { string: { name: { 5: { id: 'C-a', text: 'Где ля?' } }, is: { 5: { id: 'C-b', text: 'Это ля.' } } } } };
  assert.equal(quizLine(common, 'string', 'name', 5).id, 'C-a');
  assert.equal(quizIs(common, 'string', 5).id, 'C-b');
  assert.equal(quizLine(common, 'string', 'letter', 5), undefined);
});
test('quizShort / quizSeek: короткие реплики при ошибке', () => {
  const common = { quiz: { note: { short: { name: { D: { id: 'C-s', text: 'Это ре.' } } }, seek: { name: { A: { id: 'C-k', text: 'Ищем ля.' } } } } } };
  assert.equal(quizShort(common, 'note', 'name', 'D').text, 'Это ре.');
  assert.equal(quizSeek(common, 'note', 'name', 'A').text, 'Ищем ля.');
  assert.equal(quizSeek(common, 'note', 'name', 'D'), undefined);
});

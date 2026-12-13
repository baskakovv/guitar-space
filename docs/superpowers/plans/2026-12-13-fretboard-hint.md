# Крупный гриф: подсказка в песне и льдина — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Над дорожкой песни с ладами всплывает крупный кусочек грифа «куда прижать», а в льдине гриф становится крупным.

**Architecture:** Чистая логика выбора нот (`fret-hint-logic.js`) → компонент подсказки (`fret-hint.js`) поверх общего грифа `renderFretboard` в новом режиме «только шейка» → шаг песни выделяет под подсказку полосу и подгоняет дорожку по высоте (новая опция `aspect` у `createLane`) → льдина рисует тот же гриф крупно.

**Tech Stack:** vanilla ES-модули без сборки, SVG, `node --test` с `tests/fixtures/fake-dom.mjs`, headless Chrome (playwright-core) для снимков.

**Spec:** `docs/superpowers/specs/2026-12-13-fretboard-hint-design.md`

## Global Constraints

- Эталонный экран — планшет 1280×800 CSS-пикселей, горизонтально. Все размеры ниже — итоговые на этом экране.
- Подсказка песни: шейка не меньше 560×200; дорожка не ниже 300; диск пальца на метке не меньше 36 в диаметре; название ноты на метке — шрифт не меньше 22.
- Гриф льдины: не меньше 640×240.
- Без новых зависимостей и без озвучки; новых реплик нет.
- Вид Yousician не копируем — только идея «картинка грифа всплывает над дорожкой».
- Проверки в браузере — только `?dev=1&silent=1`, headless Chrome с `--mute-audio`; свой сервер на порту ≥ 8800 и гасится после; порт 8765 не трогать.
- Коммит: `git commit -m "…" -- <пути>` (пути — массивом zsh), в конце сообщения `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Перед выкладкой: `git grep -n -i -f .private-words -- app docs tools tests` пусто (слова не печатать).

## Review Focus

1. **Итог прохода при подсказке** — дорожка ниже, но плашка со звёздами и кнопками видна целиком и нажимается (Task 5, проверка в браузере).
2. **Режим «Кусочек»** — строка «Такты:» отъедает высоту; дорожка всё равно не наезжает на кнопки внизу (Task 5).
3. **Аккорд и лад выше 5-го (песенник)** — все метки видны, гриф удлинён, ни одна метка не обрезана (Task 1 тест `hintFrets`, Task 2 тест `frets: 7`).
4. **«Жду» после неверной ноты** — подсказка не меняется; после попадания переходит к следующей (Task 3 тест `wait`).
5. **Остальные грифы не изменились** — объяснения кота и пульт упражнения рисуются как раньше; льдина З2 (одни открытые) без грифа (Task 2 тест «по умолчанию как было», Task 6 тест).

---

### Task 1: Логика подсказки

**Files:**
- Create: `app/js/ui/visuals/fret-hint-logic.js`
- Modify: `app/js/steps/melt-logic.js`
- Test: `tests/fret-hint.test.mjs`, `tests/melt.test.mjs`

**Interfaces:**
- Consumes: `parseSF(sf) → {string, fret}` (`core/notes.js`); `leftFingerFor(fret, override)` (`ui/visuals/geometry.js`); события `buildTimeline`/`timeline`: `{beat, durBeats, sf: string[], leftFinger?}`; песня `{bars: {green, yellow, red}: Array<Array<{sf: string|string[], d, rest?}>>}`.
- Produces:
  - `Hint = { idx: number, marks: Array<{ sf: string, finger: number|null }> }`
  - `hintTargets(events, beatNow) → { now: Hint|null, next: Hint|null }`
  - `hintAt(events, idx) → { now: Hint|null, next: Hint|null }` — для «Жду»
  - `hintKey(t) → string` — одинаковые метки дают одинаковый ключ
  - `hintFrets(song, level) → number` — 0: подсказки нет; иначе `max(5, самый большой лад)`
  - `meltBoard(targets: string[]) → boolean` (в `melt-logic.js`)

- [ ] **Step 1: Write the failing tests** — `tests/fret-hint.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hintTargets, hintAt, hintKey, hintFrets } from '../app/js/ui/visuals/fret-hint-logic.js';

const ev = (beat, sf, durBeats = 1, extra = {}) => ({ beat, durBeats, sf: [].concat(sf), ...extra });
const E = [ev(4, '1-0'), ev(5, '2-1'), ev(6, '2-1'), ev(7, '1-0'), ev(8, '2-3'), ev(9, ['3-2', '2-1', '1-0'])];
const sfs = (h) => h?.marks.map((m) => m.sf) ?? null;

test('подсказка: пока звучит открытая — ярко ближайшая нота с ладом, бледно следующая другая', () => {
  const t = hintTargets(E, 4.2);
  assert.deepEqual([t.now.idx, sfs(t.now), t.next.idx, sfs(t.next)], [1, ['2-1'], 4, ['2-3']]);
  assert.deepEqual(t.now.marks[0], { sf: '2-1', finger: 1 });
});
test('подсказка: нота «прошла» через min(длительность, 0.5) доли', () => {
  assert.equal(hintTargets(E, 5.49).now.idx, 1);
  assert.equal(hintTargets(E, 5.5).now.idx, 2);
});
test('подсказка: аккорд — метки только у прижатых струн', () => {
  assert.deepEqual(sfs(hintTargets(E, 8.6).now), ['3-2', '2-1']);
  assert.equal(hintTargets(E, 8.6).next, null);
});
test('подсказка: впереди ладов нет → пусто', () => {
  assert.deepEqual(hintTargets(E, 9.6), { now: null, next: null });
});
test('подсказка: палец — как у дорожки, своё значение события главнее', () => {
  assert.equal(hintTargets([ev(0, '1-5')], 0).now.marks[0].finger, 4);
  assert.equal(hintTargets([ev(0, '2-3', 1, { leftFinger: 4 })], 0).now.marks[0].finger, 4);
});
test('подсказка «Жду»: от ожидаемой ноты; открытая — ближайшая ладовая после неё', () => {
  assert.deepEqual([hintAt(E, 3).now.idx, hintAt(E, 3).next.idx], [4, 5]);
  assert.equal(hintAt(E, 1).now.idx, 1);
});
test('подсказка: ключ не зависит от повтора той же ноты', () => {
  assert.equal(hintKey(hintTargets(E, 4.2)), hintKey({ now: { idx: 2, marks: [{ sf: '2-1', finger: 1 }] }, next: { idx: 4, marks: [{ sf: '2-3', finger: 3 }] } }));
  assert.notEqual(hintKey(hintTargets(E, 4.2)), hintKey(hintTargets(E, 7.6)));
});
test('hintFrets: открытые — 0; лады до 5 — 5; песенник с 7-м ладом — 7; паузы и аккорды учтены', () => {
  const song = (lv) => ({ bars: { green: [[{ sf: '1-0', d: 2 }, { rest: true, d: 2 }]], yellow: [[{ sf: ['2-1', '1-0'], d: 4 }]], red: [[{ sf: '1-7', d: 4 }]], ...lv } });
  assert.deepEqual([hintFrets(song(), 'green'), hintFrets(song(), 'yellow'), hintFrets(song(), 'red')], [0, 5, 7]);
});
```

В `tests/melt.test.mjs` дописать:

```js
test('meltBoard: гриф в льдине, если есть хоть одна цель с ладом', async () => {
  const { meltBoard } = await import('../app/js/steps/melt-logic.js');
  assert.equal(meltBoard(['1-0', '3-0']), false);
  assert.equal(meltBoard(['1-0', '2-1']), true);
});
```

- [ ] **Step 2: Run — must fail**

Run: `node --test tests/fret-hint.test.mjs tests/melt.test.mjs`
Expected: FAIL — модуль `fret-hint-logic.js` не найден, `meltBoard` не функция.

- [ ] **Step 3: Implement** функции из Interfaces. «Ладовое» событие — есть `sf` с ладом > 0. `now` — первое ладовое с `beat + Math.min(durBeats, 0.5) > beatNow`; `next` — первое ладовое после `now` с другим набором ладовых `sf`. `hintAt` — то же, но `now` — первое ладовое с индексом ≥ `idx`. `hintKey` — строка из `sf` меток `now` и `next` (без индексов). `hintFrets` перебирает все такты `song.bars[level]`, `sf` может быть строкой или массивом, ноты `rest` пропускаются.

- [ ] **Step 4: Run — must pass**

Run: `node --test tests/fret-hint.test.mjs tests/melt.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit** — `app/js/ui/visuals/fret-hint-logic.js app/js/steps/melt-logic.js tests/fret-hint.test.mjs tests/melt.test.mjs`, сообщение «Подсказка грифа: какие ноты показывать».

---

### Task 2: Гриф «только шейка», длинная шейка, бледные метки

**Files:**
- Modify: `app/js/ui/visuals/fretboard.js`, `app/css/visuals.css`
- Test: `tests/fretboard-neck.test.mjs`

**Interfaces:**
- Consumes: —
- Produces: `renderFretboard(el, opts)` принимает `neckOnly?: boolean` (по умолчанию false) и `neckW?: number` (ширина шейки в единицах viewBox, по умолчанию 500); метка `{ sf, finger, dim?: boolean }`. API прежний: `setMarks`, `pluck`, `destroy`, `el`.

- [ ] **Step 1: Write the failing tests** — по образцу `tests/melt-idle.test.mjs` (fake-dom: `createElementNS` → `mk(tag)`):

```js
// renderFretboard(host, {...}) на fake-dom; vb(svg) = svg.attrs.viewBox.split(' ').map(Number)
test('гриф по умолчанию — как было: viewBox -16 0 1032 …, есть корпус (.fb-zone) и розетка', …);
  // assert.deepEqual(vb(svg).slice(0, 3), [-16, 0, 1032]); findAll(svg, cls('fb-zone')).length === 1
test('гриф neckOnly: без корпуса, розетки и зоны правой руки; ширина viewBox = 168 + neckW + 24 + 16', …);
  // renderFretboard(host, { neckOnly: true, compact: true, namePill: false, neckW: 760 }) → vb(svg)[2] === 968; fb-zone 0; круга r=93 нет
test('гриф neckOnly frets: 7 — семь номеров ладов, метка 1-7 нарисована', …);
  // findAll(svg, cls('fb-fretnum')).length === 8 (0…7); setMarks([{ sf: '1-7', finger: 4 }]) → 1 элемент .fb-mark
test('бледная метка: класс dim и прозрачность 0.4; яркая рисуется после бледной', …);
  // setMarks([{ sf: '2-1', finger: 1, dim: true }, { sf: '2-3', finger: 3 }]) → marks[0] класс 'fb-mark dim', opacity '0.4'; marks[1] без dim
```

Assertions in each test as in the comments; names verbatim.

- [ ] **Step 2: Run — must fail**

Run: `node --test tests/fretboard-neck.test.mjs`
Expected: FAIL — у neckOnly ширина 1032 и есть `.fb-zone`; у бледной метки нет `dim`.

- [ ] **Step 3: Implement.** `NECK_W`/`NECK_END` — на экземпляр (`opts.neckW ?? 500`). В `neckOnly`: не рисовать корпус, древесные линии корпуса, розетку, подставку, `.fb-zone`; струны до `NECK_END + 12`; viewBox `${VB_X} 0 ${NECK_END + 24 - VB_X} ${VB_H}`; метки и номера ладов крупнее в 1.25 раза (радиус диска 30, шрифт ноты 37). `setTarget` в `neckOnly` не используется (оставить как есть). Бледная метка: `class 'fb-mark dim'`, `opacity: 0.4`, подсветка клетки 0.1; при отрисовке сначала бледные, потом яркие. CSS: при `prefers-reduced-motion` ничего нового не анимировать.

- [ ] **Step 4: Run — must pass, остальные грифы целы**

Run: `node --test tests/fretboard-neck.test.mjs tests/visuals-geometry.test.mjs tests/melt-idle.test.mjs tests/explain.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit** — «Гриф: режим «только шейка», бледные метки».

---

### Task 3: Компонент подсказки

**Files:**
- Create: `app/js/ui/visuals/fret-hint.js`
- Modify: `app/css/song.css`
- Test: `tests/fret-hint.test.mjs`

**Interfaces:**
- Consumes: Task 1 (`hintTargets`, `hintAt`, `hintKey`); Task 2 (`renderFretboard` с `neckOnly`, `neckW`, `dim`).
- Produces: `createFretHint(el, { events, frets }, render = renderFretboard) → { update(beatNow), wait(idx), destroy() }`. Рисует `render(el, { frets, labels: 'notes', compact: true, namePill: false, neckOnly: true, neckW: 760, marks: [] })`. При пустой подсказке на `el` класс `fh-off` (гриф плавно гаснет, место остаётся).

- [ ] **Step 1: Write the failing tests** — дописать в `tests/fret-hint.test.mjs` (подделка `render` считает вызовы `setMarks`, `el` — `{ classList }` из fake-dom):

```js
test('createFretHint: 600 кадров по Ёлочке-подобным событиям → setMarks не чаще смен ключа', …);
  // E из Task 1; for (b = -1; b < 11; b += 0.02) h.update(b); calls.length === число разных hintKey по тем же b (≤ 6)
test('createFretHint: бледные метки идут первыми и с dim, яркие — следом', …);
  // h.update(4.2) → последний setMarks: [{ sf: '2-3', finger: 3, dim: true }, { sf: '2-1', finger: 1 }]
test('createFretHint: впереди пусто → класс fh-off; снова есть → класс снят', …);
  // h.update(9.6) → el.classList.contains('fh-off'); h.update(4.2) → нет
test('createFretHint «Жду»: wait(idx) не меняет метки, пока idx тот же; после попадания — следующая', …);
  // h.wait(3); n = calls.length; h.wait(3); calls.length === n; h.wait(5) → яркие ['3-2','2-1']
```

- [ ] **Step 2: Run — must fail**

Run: `node --test tests/fret-hint.test.mjs`
Expected: FAIL — `fret-hint.js` не найден.

- [ ] **Step 3: Implement** по Interfaces; ключ последнего показа хранится, `setMarks` только при смене. Смена меток — мягкая: класс `fh-swap` на `el` на один кадр (`.fh-swap .fb-marks { opacity: .35 }`, `transition: opacity .15s`); `fh-off` — `opacity: 0` у всего грифа с `transition: opacity .3s`. При `prefers-reduced-motion` переходов нет. Стили — в `app/css/song.css`.

- [ ] **Step 4: Run — must pass**

Run: `node --test tests/fret-hint.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit** — «Подсказка грифа: компонент».

---

### Task 4: Дорожка по высоте (`aspect`)

**Files:**
- Modify: `app/js/ui/visuals/lane.js`
- Test: `tests/visuals-geometry.test.mjs`

**Interfaces:**
- Consumes: —
- Produces: `createLane(el, { …, aspect?: number })` — если задан, ширина viewBox `VB_W = max(базовая, round(VB_H × aspect))`; высота viewBox прежняя; без `aspect` всё как было.

- [ ] **Step 1: Write the failing test** (fake-dom, как в Task 2):

```js
test('дорожка aspect: viewBox шире по заданному отношению, высота прежняя; без aspect — 1000', …);
  // const a = createLane(hostA, { events: [ev], beatsPerBar: 4 }); const b = createLane(hostB, { events: [ev], beatsPerBar: 4, aspect: 4 });
  // [wA, hA] из viewBox a; [wB, hB] из b → wA === 1000, hB === hA, wB === Math.round(hA * 4)
  // aspect: 1 → wB === 1000 (не меньше базовой)
```

- [ ] **Step 2: Run — must fail**

Run: `node --test tests/visuals-geometry.test.mjs`
Expected: FAIL — `wB === 1000`.

- [ ] **Step 3: Implement** — `VB_W` после расчёта `VB_H`; всё, что считается от `VB_W` (`ppb`, клип, правый край), берёт новое значение.

- [ ] **Step 4: Run — must pass**

Run: `node --test tests/visuals-geometry.test.mjs tests/lane-fx.test.mjs`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit** — «Дорожка: ширина по высоте экрана».

---

### Task 5: Подсказка в шаге песни

**Files:**
- Modify: `app/js/steps/song.js`, `app/css/song.css`
- Test: браузерный сценарий `scratchpad/sbe2e/hint.mjs` (вне репозитория) + полный `npm test`

**Interfaces:**
- Consumes: Task 1 `hintFrets(song, level)`; Task 3 `createFretHint`; Task 4 `aspect`.
- Produces: на корне шага `.sg` класс `has-hint`, полоса `.sg-hint` перед `.sg-lane` — только если `hintFrets(song, level) > 0`.

- [ ] **Step 1: Write the failing browser check** — `hint.mjs` по образцу `scratchpad/sbe2e/fb.mjs` (сервер `python3 -m http.server 8857 -d app`). На 1280×800 открыть `?dev=1&silent=1&lesson=Z3&step=10` и `lesson=Z5&step=10` и проверить:
  - `.sg-hint svg.fb` есть; его прямоугольник ≥ 560×200; диск `.fb-mark-in` ≥ 36 в диаметре;
  - прямоугольник `.sg-hint` не пересекается с `.lane`; нижний край `.lane` выше верхнего края `.sg-ctl`;
  - `?lesson=Z3&step=2` (🟢): `.sg-hint` нет, `.lane` по ширине как сейчас (≈1216);
  - запустить проход «Жду» (кнопка режима) и проверить: яркая метка = ожидаемая ладовая нота; после ручного подтверждения (`manualHit` через пробел/кнопку dev) метка сменилась;
  - запустить проход «Сам» в dev-режиме до конца → плашка итога `.sg-result` видна целиком (внутри окна), её кнопки кликабельны (Review Focus 1);
  - включить «Кусочек» (строка `.sg-loop` видна) → нижний край `.lane` выше `.sg-ctl` (Review Focus 2);
  - ошибок в консоли 0; снимки `hint-z3.png`, `hint-z5.png`, `hint-wait.png`, `hint-result.png`.

Run: `node scratchpad/sbe2e/hint.mjs`
Expected: FAIL — `.sg-hint` нет.

- [ ] **Step 2: Implement.**
  - `frets = hintFrets(song, level)` один раз на шаг; если > 0 — `hintHost = h('div', { class: 'sg-hint' })` перед `laneHost`, на `root` класс `has-hint`.
  - `mountLane`: если `hintHost` — посчитать `aspect` по размеру `laneHost` (ширина и высота без рамки и полей `.lane`; при нулевых размерах `aspect` не передавать), создать дорожку с ним; пересоздать подсказку `createFretHint(hintHost, { events: tl.events, frets })` и вызвать `update(-0.01)`.
  - Цикл игры (`frame`): рядом с `ln.update(b)` — `hint?.update(b)`.
  - «Жду»: в `waitFinger()` — `hint?.wait(индекс ожидаемого события в cur.events)`; в `glide` подсказку не трогать.
  - Уничтожать подсказку там же, где дорожку (`lane?.destroy()` и уход со шага).
  - Проверить `grep -rn "createLane" app/js`: песня рисуется только из `steps/song.js` (уроки, тренировка дня, «по кусочкам»); если найдётся другой путь с песней — завести там подсказку так же и записать Ruling.
  - CSS: `.sg.has-hint .sg-hint { flex: none; height: clamp(150px, 25vh, 220px); display: flex; }`, `.sg-hint .fb { height: 100%; width: auto; }`; левый край подсказки — над левым краем дорожки.

- [ ] **Step 3: Run — must pass**

Run: `node scratchpad/sbe2e/hint.mjs`
Expected: все пункты Step 1 выполнены, ошибок 0. Снимки прочитать глазами: подсказка над линией удара, метка с пальцем и названием ноты читается, дорожка не обрезана.

- [ ] **Step 4: Run full suite**

Run: `npm test`
Expected: все тесты проходят (тест скорости AEC под нагрузкой может упасть — повторить отдельно `node --test tests/aec.test.mjs`).

- [ ] **Step 5: Commit** — `app/js/steps/song.js app/css/song.css`, «Песня: подсказка грифа над дорожкой».

---

### Task 6: Крупный гриф в льдине

**Files:**
- Modify: `app/js/steps/melt.js`, `app/css/song.css`
- Test: `tests/melt-idle.test.mjs` (или новый `tests/melt-board.test.mjs` с тем же `setup`), браузерный `scratchpad/sbe2e/melt.mjs`

**Interfaces:**
- Consumes: Task 1 `meltBoard`, `meltLeftFinger`; Task 2 `neckOnly`.
- Produces: —

- [ ] **Step 1: Write the failing tests:**

```js
test('льдина: есть цель с ладом → гриф виден и на открытой струне (метка у порожка)', …);
  // setup({ targets: ['1-0', '2-1'], rounds: 2 }); пройти раунд с целью 1-0 → .mt-fb не hidden, в нём .fb-mark
test('льдина З2: все цели открытые → грифа нет', …);
  // setup({ targets: ['1-0', '3-0'] }) → .mt-fb hidden во всех раундах
```

Browser `melt.mjs`: `lesson=Z3&step=5` и `lesson=Z3&step=9` на 1280×800 → `svg.fb` ≥ 640×240; не пересекается с `.mt-floe`, `.mt-count`, `.mt-ctl` (кнопка «Получилось ✓» показана через dev), с кругом аватара кота; снимки `melt-z3.png`, `melt-z3-open.png`.

Run: `node --test tests/melt-board.test.mjs && node scratchpad/sbe2e/melt.mjs`
Expected: FAIL — на открытой цели гриф скрыт; размер 360×109.

- [ ] **Step 2: Implement** — `const board = meltBoard(step.targets)`; гриф `renderFretboard(fbHost, { frets: 4, labels: 'none', compact: true, namePill: false, neckOnly: true, marks: [{ sf, finger }] })` в каждом раунде, если `board`; иначе скрыт. CSS `.mt-fb`: ширина `clamp(560px, 50vw, 720px)`, место — внизу по центру сцены, ниже ледяной глыбы, левее кнопки «Получилось ✓»; льдинка остаётся слева.

- [ ] **Step 3: Run — must pass**

Run: `node --test tests/melt-board.test.mjs tests/melt-idle.test.mjs tests/melt.test.mjs && node scratchpad/sbe2e/melt.mjs`
Expected: PASS; размеры и непересечения выполнены; снимки прочитаны глазами.

- [ ] **Step 4: Commit** — «Льдина: крупный гриф».

---

### Task 7: Выкладка

**Files:** —

- [ ] **Step 1:** `npm test` — всё проходит (AEC под нагрузкой — повтор отдельно).
- [ ] **Step 2:** privacy grep пусто; `git ls-files | grep -i -E 'detskie|\.gp[x345]?$|\.midi?$'` пусто.
- [ ] **Step 3:** `git push -q origin mvp:main`; дождаться `gh run list -R baskakovv/guitar-space -L 1` → `completed success` для этого коммита.
- [ ] **Step 4:** живой сайт: `js/ui/visuals/fret-hint.js` 200; `hint.mjs` против `https://baskakovv.github.io/guitar-space/` на Z3 шаг 10 — `.sg-hint svg.fb` есть, ошибок 0.
- [ ] **Step 5:** погасить свой сервер 8857.

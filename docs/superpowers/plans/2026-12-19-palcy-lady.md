# «Свой палец — свой лад» — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** научить Фёдора «номер пальца = номер лада» и зажиму у полоски: новый урок Z11 после Z3 (анимация, 4 видео, «Лесенка», «Якорь»), разминка «Якорь» в Z4–Z10, в песнях — крупный палец своего цвета, мини-рука, подсказки «глухо» и «палец соскочил?».

**Architecture:** чистая логика упражнений и сторожей (`fingers-logic.js`, `fret-watch.js`) тестируется на синтетических замерах; два новых типа шага — `fingers` (Лесенка/Якорь) и `press` (анимация зажима); песня получает подсказки через маленький модуль `fret-tip.js`. Контент Зимней — ручной JSON (Z-уроки не собираются `build_lessons.py`).

**Tech Stack:** ванильные ES-модули, SVG + Web Audio, `node --test`, озвучка `tools/gen_voice.py` (eleven_v4).

**Spec:** `docs/superpowers/specs/2026-12-19-palcy-lady-design.md`

## Global Constraints

- Тесты: `node --test tests/*.test.mjs` — всё зелёное (сейчас 1184). Новые тесты — отдельные файлы `tests/<имя>.test.mjs`.
- id урока по `^[A-Z]\d+$`: новый урок — **`Z11`**, `planet: "zima"`, в `planets.json` стоит в `order` и в `zima.lessons` сразу после `"Z3"`. Реплики урока — `Z11-01…`; общие — в `app/content/common.json`, id `C-fingers-*`.
- Пройденный урок открыт всегда (`isUnlocked`).
- Звёзды: оценка шага `drillScore(done, need, tried)` = `done >= need ? 1 : tried ? Math.max(0.3, 0.8 * done / need) : null`. «Дальше ▶» виден с начала упражнения; нажатие завершает шаг с текущей оценкой.
- Без микрофона упражнения не засчитывают пальцы: кнопка «Дальше», оценка `null`.
- Подсказки «глухо» — не чаще раза в 20 с; «глухо» и «соскочил» не показываются в выступлении (`perform`-фаза `perform`), в концерте и в «Слушай».
- Язык экрана: русский, коротко, для ребёнка 7 лет. Открытая 2-я струна — **си**, 1-я — **ми** (не «ми» для обеих).
- Видео (выбор папы — все четыре): Жолудев `youtube`/`quCS9bWTGxo`/94 с; «Большой палец за грифом» `rutube`/`0d8ffe11f71423feedfa161327b9879f`/126 с; Галимова `youtube`/`UaglmxKxh9E`/300 с; «Паучёк, ч. 1» `rutube`/`5fe98a711037e9184d8487321e369c5b`/193 с. Источник — `research/06_video-levaya-ruka.md`.
- Озвучка: модель новейшая с лучшим русским (сверить `/v1/models`, сейчас `eleven_v4`), ударения в `tts` (U+0301), сначала `--dry-run`, бюджет ≤ 6000 знаков. Ключ только из `.env`, не печатать.
- Картинки: только в чате папы «Akkordiy Character Sheet», словесные описания без имён и фото.
- Браузерные проверки — `?dev=1`/`?silent=1`, headless Chrome `--mute-audio`, порты ≥ 8800; сервер на 8765 не трогать.
- Перед выкладкой: `python3 tools/build_precache.py`; проверка приватности `git grep -n -i -f .private-words -- app docs tools tests ':!app/audio/band/LICENSE.md'` → 0 строк.
- Коммиты — явными путями, в конце `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Медленный «Якорь» (Фёдор держит до 2–3 с, потом стучит) — должен засчитываться: пауза в высоте ≤ 100 мс и тихий хвост не рвут звук (тест «медленный якорь» в задаче 2).
2. Октавная ошибка высоты (до услышан как до октавой выше на одном кадре) — не ломает «Якорь» (тест «октава — та же нота» в задаче 2).
3. Быстрая игра в песне — короткие ноты из-за следующего щипка не считаются «глухо» (тест «следующий щипок — не глухо» в задаче 3).
4. Сохранённый `current` у Фёдора в Z4–Z10 после вставки разминки — урок не падает и не перескакивает шаг (тест «отпечаток урока сменился — с начала» в задаче 7).
5. Нет микрофона / микрофон выключен на шаге `fingers` — шаг не зависает: «Дальше» и оценка `null` (тест в задаче 4).

---

### Task 1: Пройденный урок открыт всегда

**Files:**
- Modify: `app/js/store/progress.js:194-199` (`isUnlocked`)
- Test: `tests/progress.test.mjs`

**Interfaces:** Produces: `isUnlocked(s, lessonId, order)` — `true`, если `s.done[lessonId]`.

- [ ] **Step 1: Тест**

```js
test('пройденный урок открыт, даже если перед ним вставили новый', () => {
  const order = ['Z3', 'Z11', 'Z4'];
  const s = { settings: {}, done: { Z3: 3, Z4: 2 } };
  assert.equal(isUnlocked(s, 'Z4', order), true);
  assert.equal(isUnlocked(s, 'Z11', order), true);
  assert.equal(isUnlocked({ settings: {}, done: { Z3: 3 } }, 'Z4', order), false);
});
```

- [ ] **Step 2:** `node --test tests/progress.test.mjs` → FAIL (первое `assert` — `false`).
- [ ] **Step 3:** в `isUnlocked` после `unlockAll`: `if (s.done?.[lessonId]) return true;`
- [ ] **Step 4:** тот же запуск → PASS.
- [ ] **Step 5:** коммит `progress.js`, `progress.test.mjs` — «Пройденный урок открыт всегда».

### Task 2: Логика «Лесенки» и «Якоря»

**Files:**
- Create: `app/js/steps/fingers-logic.js`
- Test: `tests/fingers-logic.test.mjs`

**Interfaces:**
- Produces:
  - `createAnchor({ low, high, open, soft = false, pluckRatio = 1.8, minRms = 0.004, gapMs = 100, otherMs = 60, idleMs = 4000 })` (`low`/`high`/`open` — midi; `open` — открытая струна этой пары) → `{ level(rms, tMs), note(midi, tMs), stage() }`. `level`/`note` возвращают `null` или `{ kind: 'start'|'up'|'done'|'broken', reason? }`, `reason ∈ 'pluck'|'open'|'other'|'gap'`. `stage()` → `'idle'|'low'|'high'`.
  - `createLadder({ midis, rounds })` → `{ feed(midi) → 'step'|'run'|'wrong'|null, index(), runs(), done() }`.
  - `drillScore(done, need, tried)` (формула — в Global Constraints).
- Правила «Якоря» (решают тесты ниже):
  - щипок — скачок громкости через `createOnsetDetector` из `app/js/core/onset.js` с `ratio: pluckRatio, minRms, refractoryMs: 120`;
  - `idle → low`: нота `low` в пределах 150 мс после щипка → `start`;
  - `low → high`: нота `high` без нового щипка → `up`; `high → low` без щипка → `done`, затем `idle`;
  - нота считается той же при разнице 0 или ±12 полутонов;
  - щипок в `low`/`high` после `start` → `broken/pluck`;
  - чужая нота держится ≥ `otherMs` → `broken`: `open`, если это `open`, иначе `other`;
  - `soft: true` (запасной вариант из описания, если микрофон планшета не слышит тихий возврат): щипок с нотой `low` не позже 600 мс после `up` → `done`. Шаг пока всегда передаёт `soft: false`; переключатель папе — только после проверки на живой гитаре;
  - высоты нет дольше `gapMs` → `broken/gap`; `low` без продолжения дольше `idleMs` → тихо в `idle`.

- [ ] **Step 1: Тесты** (`feedFrames(a, [[tMs, rms, midi|null], …])` — хелпер в тесте: на каждый кадр `a.level(rms,t)`, затем `a.note(midi,t)`, если `midi != null`; собирает непустые результаты)

```js
// до=60, ре=62, открытая 2-я си=59; кадры через 20 мс
test('честный якорь: щипок до → стук ре → отпустил до', () => { /* rms 0.001 → 0.05 скачок на до, затухание; 62 без скачка; снова 60 → kinds = ['start','up','done'] */ });
test('медленный якорь: до держится 2,5 с, пауза высоты 80 мс — засчитан', () => { /* … → последний kind 'done' */ });
test('октава — та же нота: один кадр 72 вместо 60 не ломает', () => { /* → 'done' */ });
test('одним пальцем: между ре и до звучит открытая си 100 мс → broken/open', () => {});
test('скольжение: до-диез 61 между ре и до 80 мс → broken/other', () => {});
test('новый щипок на возврате к до → broken/pluck', () => {});
test('тишина 150 мс между до и ре → broken/gap', () => {});
test('soft: возврат к до новым щипком через 400 мс после up → done; без soft → broken/pluck', () => {});
test('лесенка: 60,61,62 → step, step, run; чужая нота → wrong и с начала', () => {});
test('drillScore: 4 из 4 → 1; 2 из 4 → 0.4; 0 из 4 с попыткой → 0.3; без попыток → null', () => {
  assert.equal(drillScore(4, 4, true), 1); assert.equal(drillScore(2, 4, true), 0.4);
  assert.equal(drillScore(0, 4, true), 0.3); assert.equal(drillScore(0, 4, false), null);
});
```

- [ ] **Step 2:** `node --test tests/fingers-logic.test.mjs` → FAIL (нет модуля).
- [ ] **Step 3:** реализовать `fingers-logic.js` по правилам выше.
- [ ] **Step 4:** тот же запуск → PASS, затем полный `node --test tests/*.test.mjs` → всё зелёное.
- [ ] **Step 5:** коммит — «Логика упражнений: Лесенка и Якорь».

### Task 3: Сторож «глухо» и «палец соскочил»

**Files:**
- Create: `app/js/core/fret-watch.js`
- Test: `tests/fret-watch.test.mjs`

**Interfaces:**
- Produces:
  - `createDullWatch({ shortMs = 250, lostMs = 80, silentMs = 300, quietMs = 20000 })` → `{ pluck(tMs, fretted), note(midi|null, tMs) → 'dull'|null }`. Оценивается только щипок ладовой ноты (`fretted: true`).
    - `'dull'`, если высота была меньше `shortMs` и пропала на `lostMs`;
    - `'dull'`, если высоты не было `silentMs` после щипка;
    - новый щипок раньше решения отменяет оценку;
    - после `'dull'` молчит `quietMs`.
  - `slipOf(expectedSf, heardMidi)` → `null` или `{ finger, fret, string }`: ожидался лад > 0, а услышана открытая струна этой струны. Midi открытой — `sfToMidi(\`${string}-0\`)` из `core/notes.js`, палец — `leftFingerFor(fret)` из `ui/visuals/geometry.js`.

- [ ] **Step 1: Тесты**

```js
test('ладовая нота звучит 150 мс и пропадает → dull', () => {});
test('ладовая нота звучит 600 мс → не глухо', () => {});
test('после щипка 300 мс без высоты → dull', () => {});
test('следующий щипок через 180 мс — не глухо (быстрая игра)', () => {});
test('открытая струна не оценивается', () => {});
test('второй dull раньше 20 с молчит', () => {});
test('slipOf: ждали 2-1, услышали 59 → {finger:1, fret:1, string:2}; услышали 60 → null; ждали 1-0 → null', () => {
  assert.deepEqual(slipOf('2-1', 59), { finger: 1, fret: 1, string: 2 });
  assert.equal(slipOf('2-1', 60), null); assert.equal(slipOf('1-0', 64), null);
});
```

- [ ] **Step 2:** `node --test tests/fret-watch.test.mjs` → FAIL.
- [ ] **Step 3:** реализовать.
- [ ] **Step 4:** PASS + полный прогон зелёный.
- [ ] **Step 5:** коммит — «Сторож: глухо и палец соскочил».

### Task 4: Шаг `fingers` (Лесенка и Якорь)

**Files:**
- Create: `app/js/steps/fingers.js`, `app/css/fingers.css` (подключить там же, где подключены стили других шагов — найти `melt.css` в `app/index.html`)
- Modify: `app/js/core/lesson.js` (`STEP_TYPES` + проверка полей), `app/js/ui/lesson-player.js:50` (`BUILT_STEPS`), `app/content/common.json` (ветка `fingers`)
- Test: `tests/fingers-step.test.mjs`, `tests/lesson.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`createAnchor`, `createLadder`, `drillScore`), Task 3 (`createDullWatch`), `renderFretboard` (`ui/visuals/fretboard.js`), `ensureMic`, `micOk`, `listen` (`steps/mic-util.js`), `wasSeen`/`markSeen`/`seenKey` (`steps/song-logic.js`).
- Produces: тип шага `fingers`:
  - `drill: 'ladder'|'anchor'`;
  - ladder — `string` (1–6), `frets` (возрастающие лады 1–4), `rounds`;
  - anchor — `pairs` (`[[lowSf, highSf], …]`, одна струна, лад high > low > 0), `rounds` (честных на каждую пару), `seconds?` (лимит разминки);
  - `prompt?` — без него говорится `common.fingers.ladder` / `common.fingers.anchorWarmup`;
  - `dad?`.
  - Шаг возвращает `{ score: drillScore(…) }`.
- Реплики `common.fingers`: `ladder`, `anchorWarmup`, `honest`, `pluck`, `open`, `other`, `gap`, `run`, `dull`, `slip1`…`slip4`. Тексты короткие, по слогам читаемые. Примеры: `pluck` — «Не щипай заново! Ре — стукни пальцем 3.»; `open` — «Палец 1 отпустил? Пусть стоит на первом ладу.»; `slip1` — «Палец 1 стоит на первом ладу?».

Сцена: `ui.layout('wide')`, крупный гриф `renderFretboard` с метками целей (`finger` = номер лада), текущая цель светится; для «Якоря» три огонька «① щипок до → ② стук ре → ③ отпусти — до». Кнопка «Дальше ▶» — `ui.setNext()` вызывается сразу после реплики, шаг ждёт `Promise.race` между нажатием и выполнением всех кругов; по выполнении — похвала и «Дальше» остаётся. Подписка на `level` и `note` через `listen`, `app.mic.tail(true)` на время шага и `tail(false)` в `onCancel`. Реплика `prompt` при повторе шага в том же уроке не звучит (`wasSeen`). «Глухо» — табличка и `common.fingers.dull`.

- [ ] **Step 1: Тесты** (фальшивые `app`/`ui`/микрофон — как в `tests/melt.test.mjs` и `tests/tuner-ui.test.mjs`)

```js
test('валидатор: fingers/anchor без pairs — ошибка; пара с разных струн — ошибка; ladder с frets [3,1] — ошибка', () => {});
test('якорь: 2 честных из rounds 2 → шаг завершён, score 1, сказано common.fingers.honest', async () => {});
test('якорь: broken/open → сказано common.fingers.open, счёт не растёт', async () => {});
test('Дальше в начале: нажали сразу → score null (не было попыток)', async () => {});
test('нет микрофона: шаг сразу даёт Дальше, score null', async () => {});
test('seconds: 30 — по истечении показ итога и Дальше, score по drillScore', async () => {});
test('повтор шага в уроке — prompt не звучит', async () => {});
test('лесенка: 3 прохода 60-61-62 при rounds 3 → score 1', async () => {});
```

- [ ] **Step 2:** `node --test tests/fingers-step.test.mjs tests/lesson.test.mjs` → FAIL.
- [ ] **Step 3:** реализовать шаг, валидатор, `BUILT_STEPS`, реплики, стили.
- [ ] **Step 4:** PASS + полный прогон зелёный.
- [ ] **Step 5:** снимок 1280×800 обоих упражнений (`?dev=1`, чистый профиль), посмотреть глазами: гриф крупный, ничего не вылезает.
- [ ] **Step 6:** коммит — «Шаг «Свой палец»: Лесенка и Якорь».

### Task 5: Анимация «Как прижимать струну» — шаг `press` (исполнитель — opus)

**Files:**
- Create: `app/js/audio/fret-sounds.js`, `app/js/ui/visuals/press-scene.js`, `app/js/steps/press.js`, `app/css/press.css`
- Modify: `app/js/core/lesson.js` (`press` в `STEP_TYPES` + проверка), `app/js/ui/lesson-player.js` (`BUILT_STEPS`)
- Test: `tests/press.test.mjs`

**Interfaces:**
- Produces:
  - `playFretSound(ctx, out, kind, midi, t)`, где `kind ∈ 'ring'|'dull'|'buzz'`:
    - `ring` — обычный щипок, как `synth.pluck`;
    - `dull` — короткий (~0,15 с), приглушённый;
    - `buzz` — щипок с дребезгом.
  - `PRESS_SCENES` — массив `{ id, view: 'top'|'side', beats: [...] }` для трёх сцен:
    - `rule` — «номер пальца = номер лада», плюс контраст «один палец прыгает ✗»;
    - `shape` — «домик», кончик, большой палец за грифом, короткий ноготь;
    - `spot` — три положения пальца: далеко от полоски (`buzz`), на полоске (`dull`), сразу перед полоской (`ring` ✓).
  - `createPressScene(el, { app })` → `{ play(sceneId) → Promise, stop(), destroy() }`.
  - Шаг `press`: `scenes: [{ id, line: {id,text} }]`, где `id` берётся из `PRESS_SCENES`. Порядок шага: для каждой сцены реплика, затем анимация, затем кнопки «🔁 Ещё раз» и «Дальше ▶». Шаг возвращает `{ score: null }`.
- Качество — главное (слова папы). Требования:
  - векторная сцена в стиле игры, офлайн;
  - детская рука, плавное движение, вибрация струны;
  - звук в такт движению;
  - крупно на 1280×800;
  - никаких чужих картинок.

- [ ] **Step 1: Тесты:** валидатор `press` (неизвестная сцена — ошибка); `PRESS_SCENES` содержит `rule`, `shape`, `spot`, а в `spot` три положения со звуками `buzz`, `dull`, `ring`; шаг на фальшивом `ui` говорит реплики по порядку, «Ещё раз» повторяет сцену без реплики, «Дальше» — `{score:null}`.
- [ ] **Step 2:** `node --test tests/press.test.mjs` → FAIL.
- [ ] **Step 3:** реализовать.
- [ ] **Step 4:** PASS + полный прогон зелёный.
- [ ] **Step 5:** снимки 1280×800: по 3 кадра на сцену. Opus сам смотрит их и доводит картинку до хорошего качества.
- [ ] **Step 6:** коммит — «Анимация: как прижимать струну».

### Task 6: Песня — крупный палец, мини-рука, «глухо» и «соскочил»

**Files:**
- Create: `app/js/ui/fret-tip.js`
- Modify: `app/js/ui/scene/scene.js:113`, `app/js/ui/scene/paint.js:217` (`mark`), `app/js/steps/song.js` (`paintFinger`, `waitApply`, слушатели нот и щипков), `app/css/player.css`
- Test: `tests/fret-tip.test.mjs`, `tests/song-scene-step.test.mjs`

**Interfaces:**
- Consumes: Task 3 (`createDullWatch`, `slipOf`), `renderHand` (`ui/visuals/hand.js`, `setHighlight`), `fingerStyle` (`ui/visuals/finger-style.js`), реплики `common.fingers.dull` и `slipN` из Task 4.
- Produces:
  - `painter.mark` принимает `finger`: заливка цветом пальца `fingerStyle(finger).color`, кольцо цветом ноты, номер крупнее в 1,25 раза (как `fingerBadge` в `fretboard.js`). `scene.js` передаёт `finger` для ладовых нот.
  - `createFretTip(host, { app, ui })` → `{ show(kind: 'dull'|'slip', { finger }), destroy() }`:
    - карточка с текстом и мини-левой рукой, в которой подсвечен нужный палец;
    - говорит реплику;
    - сама прячется через 3 с.
  - В песне: если в уроке есть ладовые ноты, рядом с легендой пальцев стоит мини-левая рука. В момент подсветки правого пальца (`paintFinger`) она подсвечивает левый палец текущей ладовой ноты.
- Подсказка «соскочил» — только в «Жду» (`cur.kind === 'wait'`): неверная нота, а `slipOf(ожидаемая sf, услышанная midi)` не `null`.
- Подсказка «глухо» — везде, кроме фазы выступления, концерта и «Слушай». Источник — `createDullWatch`: щипок ладовой ожидаемой ноты, затем ноты.

- [ ] **Step 1: Тесты**

```js
test('fret-tip: show slip {finger:3} → карточка с текстом про палец 3, рука подсвечивает 3, через 3 с скрыта', () => {});
test('песня «Жду»: ждали 2-1, сыграна открытая 59 → показан slip с пальцем 1', async () => {});
test('песня «Жду»: ждали 2-1, сыграна 62 → slip не показан (просто неверная нота)', async () => {});
test('выступление: глухая ладовая нота — подсказки нет', async () => {});
test('сцена: ладовая метка рисуется с finger = номер пальца', () => {});
```

- [ ] **Step 2:** `node --test tests/fret-tip.test.mjs tests/song-scene-step.test.mjs` → FAIL.
- [ ] **Step 3:** реализовать.
- [ ] **Step 4:** PASS + полный прогон зелёный.
- [ ] **Step 5:** снимок Z4, шаг песни 🟡 в «Жду» 1280×800: номера пальцев видны крупно, мини-рука не перекрывает гриф и кнопки.
- [ ] **Step 6:** коммит — «Песня: палец своего цвета, мини-рука, подсказки глухо и соскочил».

### Task 7: Контент — урок Z11, разминки в Z4–Z10

**Files:**
- Create: `app/content/lessons/Z11.json`
- Modify: `app/content/planets.json`, `app/content/lessons/Z4.json` … `Z10.json`
- Test: `tests/content.test.mjs`, `tests/lesson-player.test.mjs`

**Interfaces:** Consumes: типы `fingers` (Task 4), `press` (Task 5), `video`, `say`, `song`, `checkStrings`, `finish`.

Урок `Z11` «Свой палец — свой лад», `kind: "new"`, `dad` — коротко для папы: зачем урок, что видео можно пропустить «Дальше», что «Якорь» засчитывается только честно. Шаги по порядку:
1. `say` ritual — привет. Картинка начала: `show: {kind:'sprite', src:'lessons/palcy-start'}` (файл появится в задаче 8).
2. `checkStrings`.
3. `say` new — «одним пальцем — рука прыгает; у каждого пальца свой лад», `show: {kind:'hand', hand:'left'}`.
4. `press` — сцены `rule`, `shape`, `spot`.
5. `video` — Жолудев.
6. `video` — «Большой палец за грифом».
7. `video` — Галимова. Для всех видео поля `platform`, `videoId`, `seconds` из Global Constraints, `title` — русское название.
8. `say` — «номер пальца = номер лада», `show: {kind:'fretboard', marks:[{sf:'1-1',finger:1},{sf:'1-2',finger:2},{sf:'1-3',finger:3}]}`.
9. `video` — «Паучёк, ч. 1».
10. `fingers` ladder: `string 2`, `frets [1,2,3]`, `rounds 3`.
11. `fingers` ladder: `string 1`, `frets [1,2,3]`, `rounds 3`.
12. `say` — как играть «Якорь», `show` — гриф с 2-1 (палец 1) и 2-3 (палец 3).
13. `fingers` anchor: `pairs [["2-1","2-3"]]`, `rounds 3`.
14. `fingers` anchor: `pairs [["1-1","1-3"]]`, `rounds 3`.
15. `song`: `elochka`, `yellow`, `bars [0,2]`, `tempo 50`, `perform: true`, `finger` как в Z3 шаг 10; prompt про пальцы.
16. `say` final — картинка конца `lessons/palcy-end`.
17. `finish`.

Разминка в Z4–Z10: перед первым шагом `song` с `level` ≠ `green` вставить `{ "type": "fingers", "block": "warmup", "drill": "anchor", "pairs": [["2-1","2-3"],["1-1","1-3"]], "rounds": 1, "seconds": 30 }` без `prompt`.

- [ ] **Step 1: Тесты:**
  - Z11 стоит в `order` и в `zima.lessons` сразу после Z3;
  - в каждом из Z4–Z10 перед первым ладовым шагом `song` есть `fingers/anchor`;
  - в Z11 четыре видео с id из списка;
  - отпечаток урока сменился → урок продолжается с начала (найти `resumeFrom` и `fp` в `lesson-player.js`; если такой тест уже есть, сослаться на него).
- [ ] **Step 2:** `node --test tests/content.test.mjs tests/lesson-player.test.mjs` → FAIL.
- [ ] **Step 3:** написать JSON (реплики `Z11-01…` по порядку, тексты для 7 лет).
- [ ] **Step 4:** PASS + полный прогон зелёный.
- [ ] **Step 5:** коммит — «Урок «Свой палец — свой лад» и разминка Якорь в Z4–Z10».

### Task 8: Картинки начала и конца урока

**Files:** Create: `app/assets/lessons/palcy-start.webp`, `app/assets/lessons/palcy-end.webp`.

- [ ] **Step 1:** в Chrome открыть чат папы «Akkordiy Character Sheet», другие чаты не трогать. Попросить по словесному описанию две картинки в стиле героев:
  - кот-капитан Аккордий показывает мальчику, как левая рука держит гитару: пальцы «домиком», большой палец за грифом;
  - мальчик довольный, ёлочка мигает огоньками.
- [ ] **Step 2:** сохранить файлы в отдельную папку scratchpad, затем перевести в webp ≤ 200 КБ и положить в `app/assets/lessons/`.
- [ ] **Step 3:** открыть Z11 в `?dev=1` и убедиться, что картинки видны на шагах 1 и 16.
- [ ] **Step 4:** коммит — «Картинки урока «Свой палец»».

### Task 9: Озвучка

- [ ] **Step 1:** сверить `/v1/models` и записать в журнал, что новейшая модель с лучшим русским — `eleven_v4`.
- [ ] **Step 2:** `env -u NODE_TLS_REJECT_UNAUTHORIZED python3 tools/gen_voice.py --dry-run --only <id реплик Z11 и C-fingers>`. Число знаков должно быть ≤ 6000. Проверить ударения в `tts`: «лад», «ладу́», «на пе́рвом ладу́».
- [ ] **Step 3:** тот же запуск без `--dry-run` → mp3 для всех новых реплик, `manifest.json` обновлён.
- [ ] **Step 4:** коммит — `app/audio/voice/` (только новые файлы и манифест).

### Task 10: Проверка и выкладка

- [ ] **Step 1:** полный прогон `node --test tests/*.test.mjs` и `cd tools && python3 -m unittest test_gen_voice` — всё зелёное.
- [ ] **Step 2:** снимки 1280×800 в headless Chrome: Z11 (анимация, лесенка, якорь, песня), Z4 (разминка, песня в «Жду»); консоль чистая.
- [ ] **Step 3:** `python3 tools/build_precache.py`, проверка приватности → 0.
- [ ] **Step 4:** финальное ревью всей ветки (opus), исправления важных находок.
- [ ] **Step 5:** `git push -q origin mvp:main && git push -q origin mvp`, дождаться сборки Pages, сверить shasum файлов сайта с локальными.

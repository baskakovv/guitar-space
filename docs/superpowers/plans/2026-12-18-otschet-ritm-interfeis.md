# Отсчёт, честный ритм, «Заново», понятные экраны, тюнер, песенник — план

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** выполнить описание `docs/superpowers/specs/2026-12-18-otschet-ritm-interfeis-design.md` (одобрено папой 18.12).

**Architecture:** ванильные ES-модули без сборки (`app/js`), тесты `node --test tests/*.test.mjs`. Чистая логика — в `core/*` и `steps/*-logic.js` (тестируется), DOM — в `ui/*` и `steps/*.js`.

**Spec:** `docs/superpowers/specs/2026-12-18-otschet-ritm-interfeis-design.md`

## Global Constraints
- Планшет 1280×800 горизонтально; цели касания для ребёнка не меньше 96 px.
- Без новых загрузок и без новой озвучки (только готовые реплики `common.countIn`, `cueLines` и т. п.).
- Проверка приватности перед выкладкой; файлы песен папы только локально (`~/Downloads/detskie_pesni`), в git не попадают.
- Браузерные проверки только `?silent=1`/`--mute-audio`; свои порты ≥ 8800.

## Review Focus
1. Песня с затактом (`elochka`): отсчёт два такта, затакт внутри второго такта, оценка выступления не считает затакт и щипки на счёт.
2. «Заново» посреди прогона: старые щелчки, голос счёта и метки не доигрывают поверх нового прогона; микрофон не принимает хвосты.
3. Быстрые хлопки «пулемётом» не дают ≥ 0,6 ни в поезде, ни в дуэли, ни в пульсе; один случайный лишний — почти не снижает.
4. Дуэль без микрофона — только экран; с микрофоном стук по планшету не засчитывается дважды.
5. Тюнер после «Все струны настроены» показывает живую стрелку ближайшей струны.

---

### Task 1: отсчёт два такта (логика)
**Files:** `app/js/core/perform.js` (`countIn`), `app/js/core/song.js` (`layout` по умолчанию), `app/js/steps/song-logic.js` (`loopPass`), `tests/perform*.test.mjs`, `tests/song-logic.test.mjs`
- `countIn(beatsPerBar)` → `{bars, ids}`: 2/4 → 4 такта, остальные → 2 такта; ids по кругу 1..min(4, bpb).
- `layout(song, level, opts)`: `countInBars` по умолчанию `countIn(meter).bars`.
- `loopPass(k, …)`: первый проход и проходы с затактом — `countIn(meter).bars`.
- `song.js`: все прогоны (`scoredPass`, `waitPass` не трогаем — без отсчёта по времени? `waitPass` остаётся с отсчётом 0 тактов на дорожке) берут длину из `countIn`; голосовой счёт в «Сам/Вместе/Кусочек» тоже (`countInSchedule`).
- Тесты: `countIn(4).bars === 2`, `countIn(3).ids.length === 6`, `countIn(2).bars === 4`; `timeline(elochka)` — `countInBeats === 8`, затакт внутри счёта.

### Task 2: полоска счёта «1 и 2 и 3 и 4 и»
**Files:** создать `app/js/ui/count-strip.js` + `app/css/count-strip.css` (подключить в `index.html`), `tests/count-strip.test.mjs` (чистая часть `countCells`).
- `countCells({beatsPerBar, bars, pickupBeats=[]})` → `[{beat, label, and: bool, bar, entry: bool}]` (числа на долях, «и» на половинах; `entry` — счёт, где вступает первая нота затакта).
- `createCountStrip({beatsPerBar, bars, pickupBeats})` → `{el, at(beat), destroy()}`: крупные цифры, маленькие «и», текущая клетка горит, пройденные гаснут; на `entry` — значок ноты и «вступай».
- Встроить: сцена песни (над дорожкой, пока `beat < countInBeats`), ритм-поезд, пульс, дуэль.

### Task 3: честный ритм
**Files:** `app/js/core/rhythm.js` (`judgeRhythm`), `app/js/steps/rhythm.js`, `app/js/steps/echo-logic.js` (пульс), `app/js/steps/pulse.js`, `app/js/ui/rhythm-train.js`, тесты.
- `judgeRhythm`: `accuracy = sum / (notes + extra)`; вернуть `extraAt: [beat]` (где пришлись лишние).
- `judgePulse(taps, mpb, steady, {beats})`: при `|taps − beats| > beats/4` — `steady: false`.
- `tapOffset(errsMs)` — медиана ошибок совпавших касаний, ограничение [−40, 120] мс, при < 4 совпадениях — 0; поезд при оценке «Стучи» вычитает сдвиг.
- Касание — по `e.timeStamp`.
- Поезд: `train.extra(beat)` — красный крестик на вагоне доли.
- Тесты: пулемёт 4× → < 0,5; один лишний из 8 → ≥ 0,85; пульс с двойными касаниями → не ровно; `tapOffset`.

### Task 4: дуэль
**Files:** `app/js/core/rhythm-hall.js`, `app/js/ui/rhythm-hall.js`, `app/js/steps/rhythm.js`, тесты `tests/rhythm-hall*.test.mjs`.
- `duelPattern(words, rnd, {bars=2, meter=4})` → строка рисунка; слова — из открытых уровней игрока (`vocabOf(levels)`), первая доля — звучащая, без повторов в дуэли.
- `duel()` → `turn().level` — сгенерированный `{id, title, pattern, meter, tempo}`.
- Шаг: способ `any` — микрофон (хлопок или струна) и экран; кто первым начал круг, тот источник до конца круга; без микрофона — экран. Площадка — вся нижняя половина экрана.

### Task 5: «⟲ Заново» и порядок кнопок
**Files:** `app/js/steps/song.js`, `app/js/steps/rhythm.js`, `app/js/steps/pulse.js`, `app/js/ui/lesson-player.js`, css.
- Во время прогона: «■ Стоп» и «⟲ Заново»; «Заново» — остановить и сразу этот же прогон с отсчётом, без реплик. Остальные кнопки во время прогона скрыты.
- «Смотри» — один раз за шаг.
- Верхний «Ещё раз» убрать; в панели «Папе» — «🔁 Шаг заново».

### Task 6: понятные экраны
**Files:** создать `app/js/ui/nudge.js` (+ тест чистой части), `app/js/ui/action-cue.js`, `app/js/ui/lesson-player.js`, `app/js/ui/home.js`/`rooms.js`, `app/js/ui/map.js`, css.
- Табличка «что делать» в верхнем ряду: значок + слово, всегда видна.
- `createNudge({root, idleMs=5000})`: если нет касаний `idleMs`, над видимым `[data-main]` качается 👆; касание прячет.
- `data-main` у: «Дальше», «Играть», «Готов!», «Продолжить полёт», следующий урок на карте.

### Task 7: тюнер — живая стрелка (помощник)
**Files:** `app/js/steps/tune-logic.js`, `app/js/ui/tuner.js`, тесты.
- После готовности и для «уже настроенной» струны — центы к ближайшей открытой струне (`nearestString(freq)`), стрелка и подпись живые.

### Task 8: песенник — правильная мелодия (помощник)
**Files:** `app/js/songbook/arrange.js`, тесты.
- `pickMelodyTrack`: имя → слова песни → одноголосность → высота.
- Мелодия многоголосной дорожки: голос 1, если он одноголосный и сверху; иначе «линия неба с удержанием».
- Тесты на модельных файлах: мелодия + бас + перебор в одной дорожке; вокал + аккорды; два голоса.

### Финал
- Весь набор тестов, снимки 1280×800, проверка приватности, ревью ветки (opus), выкладка.

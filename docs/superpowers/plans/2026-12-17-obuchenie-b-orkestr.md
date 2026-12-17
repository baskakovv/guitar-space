# Этап 2Б «Оркестр» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Папа выбрал: делать всё сразу, показать готовое.

**Goal:** спасённый музыкант по-настоящему играет в песнях: барабаны, контрабас, скрипка, клавиши.

**Architecture:** записи один раз вырезаются из MuseScore_General.sf3 инструментом `tools/build_band.py` в маленькие mp3; `audio/band.js` загружает их и играет через общий синтезатор (та же шина, лимитер, отмена, журнал нот для микрофона); `core/band.js` сочиняет партии из аккордов песни и её стиля. Нет записи или музыкант не спасён — песня звучит как раньше.

**Tech Stack:** ванильные ES-модули, Web Audio, Python + numpy + ffmpeg только для сборки звуков.

**Spec:** docs/superpowers/specs/2026-12-17-obuchenie-design.md

## Global Constraints
- В приложение попадают только нужные ноты; всё вместе ≤ 1,5 МБ; лицензия MIT и имена авторов лежат рядом с записями.
- Оркестр никогда не звучит в регистре ребёнка ±1 полутон.
- Правила «Вместе» и «Сам» прежние: в «Сам» слышен только тихий метроном, если папа не включил оркестр.
- Работа без сети, без сборки; запись не загрузилась — песня не молчит и не падает.
- Прогресс Фёдора сохраняется.

## Review Focus
1. Записи ещё не загрузились, а ребёнок уже нажал «Играть» — песня начинается вовремя, прежним звуком.
2. Удар барабана совпал с нотой ребёнка — нота засчитана, удар не стал ошибкой.
3. Песня 3/4, затакт и повтор кусочка — бас и барабаны стоят на своих долях.
4. Песня папы из «Песенника» без аккордов — барабаны можно, бас и клавиши не выдумывают гармонию.
5. «Стоп» и уход посреди песни — музыканты замолкают сразу.

### Task 1: Записи музыкантов
**Files:** Create `tools/sf3.py`, `tools/build_band.py`, `app/audio/band/` (mp3, `band.json`, `LICENSE.md`); Test `tests/band-assets.test.mjs`
**Interfaces:** Produces `band.json = {v:1, bass|violin|keys: {notes:[{midi,file}], sustain:boolean}, drums:{kick,snare,rim,hat,open,crash,tamb,shaker,block,triangle: file}}`
- [ ] Падающий тест: у каждого файла из band.json есть mp3 и наоборот; соседние ноты не дальше 4 полутонов; бас 28–50, скрипка 60–91, клавиши 48–88; всё ≤ 1,5 МБ; в LICENSE.md есть Frank Wen, Michael Cowgill, S. Christian Collins и текст MIT.
- [ ] Реализовать: ноты берутся на родной высоте записи, петля держит долгие ноты, громкость инструментов выровнена. PASS, коммит «Оркестр: записи музыкантов».

### Task 2: Проигрыватель
**Files:** Create `app/js/audio/band.js`; Modify `app/js/audio/synth.js` (`sample`), `app/js/main.js` (`app.band`); Test `tests/band-player.test.mjs`
**Interfaces:** Produces `createBand({ctx, synth, playlog, getJson, getBytes}) → {load(insts): Promise<Set>, has(inst), play({inst, midi, hit, when, dur, gain}): boolean}`; `synth.sample(buffer, when, {rate, gain, dur, offset, release})`
- [ ] Падающие тесты: нота берёт ближайшую запись и верную скорость; тишина в начале mp3 срезана; повторный load не качает снова; сбой загрузки → `has` false, `play` возвращает false; нота с высотой пишется в playlog, удар — нет; `synth.cancel()` обрывает и музыкантов.
- [ ] Реализовать, PASS, коммит «Оркестр: проигрыватель».

### Task 3: Партии
**Files:** Create `app/js/core/band.js`; Modify `app/js/core/song.js` (проверка `band`), `app/content/planets.json` не трогать; Test `tests/band-parts.test.mjs`
**Interfaces:** Produces `STYLES = ['march','waltz','lullaby','dance']`; поле песни `band?: {style}`; `bandParts(song, level, opts, musicians) → [{beat, durBeats, inst, midi|hit, gain}]`; `musiciansOf(state, planets) → ['drums',…]` по полю планеты `musician`; `chordTones(name) → [pc]`
- [ ] Падающие тесты: сильная доля — бочка, слабая — малый; вальс «ум-ца-ца»; бас играет тон аккорда на сильную долю; ничто не попадает в регистр ребёнка ±1 (все песни, уровни, музыканты); затакт без баса; повтор `bars` даёт только свои такты; без аккордов — одни барабаны; колыбельная без бочки; незнакомый стиль — ошибка при загрузке; `musiciansOf` — только планеты, пройденные целиком.
- [ ] Реализовать, PASS, коммит «Оркестр: партии музыкантов».

### Task 4: Оркестр в песнях
**Files:** Modify `app/js/steps/song-logic.js` (`scheduleItems`), `app/js/steps/song.js`, `app/content/songs/{elochka,jingle,meow}.json`; Test `tests/song-logic.test.mjs`, `tests/song-scene-step.test.mjs`
**Interfaces:** `scheduleItems({…, band})`; `band` заменяет прежний бас и щелчки (щелчки остаются тихими, если барабанов нет)
- [ ] Падающие тесты: нет музыкантов — расписание прежнее нота в ноту; есть барабаны — щелчков нет, счёт перед песней щёлкает; есть бас — прежнего баса нет; «Сам» — только метроном; ноты музыкантов в списке утечек, удары — нет.
- [ ] Реализовать; `?band=all` в dev включает всех. PASS, коммит «Оркестр играет в песнях».

### Task 5: Подтяжка и пальцы приёмов на грифе
**Files:** Modify `app/js/ui/scene/{paint,scene}.js`; Test `tests/scene.test.mjs`
- [ ] Падающий тест: на большом грифе у ноты с подтяжкой струна изогнута (есть кривая) и есть «½»/«1 тон»; у H и P — дуга от прошлого лада к этому с буквой. Реализовать, PASS, коммит «Гриф: как сделать приём».

### Task 6: Проверка звука
- [ ] Рендер трёх песен со всеми музыкантами в OfflineAudioContext: пик ≤ 0,99, партия ребёнка громче любого музыканта, ничего не звучит после `cancel`. Прогон `scene.mjs` «ВСЁ OK», `npm test`, приватность. Файл для прослушивания папе — вне репозитория.

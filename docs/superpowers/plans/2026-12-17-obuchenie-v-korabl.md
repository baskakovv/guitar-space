# Этап 2В «Корабль и сюжет» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Папа выбрал: делать всё сразу, показать готовое.

**Goal:** главный экран становится кораблём с пятью комнатами, у истории появляются герои, планеты и ремонт, у Аккордия — гардероб и каюта.

**Architecture:** вся логика «что открыто» — чистые функции от прогресса (`core/ship.js`), без новых счётчиков; комнаты — один экран `home` с параметром `room`; сюжет — новый шаг урока `story`; рисунки лежат в `app/assets` и заменяемы без правки кода.

**Tech Stack:** ванильные ES-модули, CSS, WebP.

**Spec:** docs/superpowers/specs/2026-12-17-obuchenie-design.md

## Global Constraints
- Новые вещи появляются только за игру на гитаре; не музыка занимает не больше минуты подряд.
- Прогресс, звёзды и кепки Фёдора сохраняются; старый файл прогресса открывается.
- Экран 1280×800 и 1024×600 без прокрутки в комнатах; кнопки не меньше 64 px; работает без сети.
- Отсылка — сказка братьев Гримм; песни, слова и образы мультфильма не используются. Тишина озорная, не страшная.
- Уроки К и З не переделываются.

## Review Focus
1. Фёдор с прогрессом «середина Зимней планеты» открывает обновление: ничего не потеряно, кепки можно надеть сразу.
2. Рисунок не загрузился — комната и герой остаются понятными (подпись, знак), ничего не падает.
3. Нет микрофона — каюта и уход не тупик: объяснение и кнопка назад.
4. Быстрые нажатия по комнатам и выход посреди сцены — голоса не накладываются, таймеры сняты.
5. Надетая кепка исчезла из наград (перенос прогресса) — Аккордий просто без кепки.

### Task 1: Шаг «сюжет» и герои
**Files:** Create `app/content/heroes.json`, `app/js/steps/story.js`, `app/css/story.css`; Modify `app/js/core/lesson.js`, `app/js/ui/lesson-player.js`, `tools/gen_voice.py`, `app/index.html`, `app/js/main.js`; Test `tests/story.test.mjs`, `tools/test_gen_voice.py`
**Interfaces:** шаг `{type:'story', block, bg?, frames:[{who, pose, id, text, tts?}]}`; `who` — ключ heroes.json: `akk, drums, violin, bass, keys, hush`; `heroes.json = {key:{name, voice, poses:[…]}}`; рисунок героя `assets/heroes/<key>-<pose>.webp`; `voiceLines` отдаёт `who`
- [ ] Тесты: незнакомый герой или поза — ошибка урока; 1–6 кадров; касание листает, голос прошлого кадра замолкает; без голоса кадр держится по длине текста; отмена снимает таймеры; нет рисунка — имя и реплика на месте; голос реплики выбирается по герою. PASS, коммит «Сюжет: шаг с героями».

### Task 2: Что открыто — чистая логика
**Files:** Create `app/js/core/ship.js`, `app/content/ship.json`; Modify `app/js/store/progress.js`; Test `tests/ship.test.mjs`, `tests/progress.test.mjs`
**Interfaces:** `planetColor(state, planet) → 0..1`; `shipParts(state, planets, parts) → {done, total, parts:[{id,title,ok}], next}`; `decorOpen(state, items) → Set`; `capsOf(state, planets) → [{id,label,got}]`; `news(before, after, content) → {kind:'musician'|'part'|'decor', …}|null`; `progress.look = {cap: id|null, decor: {slot: id}}`, `wearCap(s, id|null)`, `placeDecor(s, slot, id|null)`; `progress.care = {день: [что сделано]}` → `careDone(s, what, dateISO)`
- [ ] Тесты: цвет планеты растёт с каждым уроком; незаработанную кепку и вещь надеть нельзя; одна новость за урок, важнее музыкант; старый прогресс получает пустой `look`; повтор урока новости не даёт. PASS, коммит «Корабль: что открыто».

### Task 3: Кепка на Аккордии
**Files:** Modify `app/js/ui/akkordiy.js`, `app/css/main.css`; Test `tests/akkordiy-cap.test.mjs`
**Interfaces:** `akkordiy.wear(id|null)`; `CAP_AT[pose] = {x, y, w, rot}` в долях рисунка
- [ ] Тесты: кепка есть во всех шести позах и едет за позой; снята — рисунка нет; сбой рисунка — без кепки. Снимки шести поз просмотрены. PASS, коммит «Аккордий носит кепки».

### Task 4: Комнаты корабля
**Files:** Create `app/js/ui/rooms.js`, `app/css/ship.css`; Modify `app/js/ui/home.js`; Test `tests/rooms.test.mjs`
**Interfaces:** `showScreen('home', {room?})`, `ROOMS = ['bridge','engine','practice','stage','cabin']`; комната запоминается до перезапуска
- [ ] Тесты: пять комнат и переход в каждую; мостик: «Продолжить полёт»/«Новый урок», карта, тюнер, грамота, папа; машинное: бак, сколько ещё нужно, ремонт; репетиционная: ритм, дуэль, тренировки, тренировка дня; зал: музыканты (спасённый играет фразу, остальные — силуэты), песни, альбом; каюта: гардероб, вещи, «Играй нотами», уход. Быстрые нажатия не копят таймеры. PASS, коммит «Корабль: комнаты».

### Task 5: Каюта: ноты и уход
**Files:** Create `app/js/ui/cabin.js`; Test `tests/cabin.test.mjs`
**Interfaces:** `cabinGame(stage, {mode:'play'|'feed'|'wash'|'sleep', notes}, app, {signal}) → {done}`; вход — высота с микрофона; уход — 5 названных нот из знакомых, раз в день каждый
- [ ] Тесты: нота двигает Аккордия выше или ниже и подписана; в уходе засчитана только названная нота, ошибка не отнимает; после второй ошибки показан лад; без микрофона — объяснение и выход; сделанное сегодня отмечено. PASS, коммит «Каюта: Аккордий отвечает нотам».

### Task 6: Карта шести планет
**Files:** Modify `app/js/ui/map.js`, `app/css/main.css`, `app/js/core/*` по нужде; Test `tests/map.test.mjs`
- [ ] Тесты: планеты на одном маршруте, нажатая показывает свои уроки; открыта та, где Фёдор сейчас; насыщенность рисунка — по `planetColor`; у планеты музыканта силуэт до спасения; закрытая — «Долетим — узнаем». PASS, коммит «Карта: маршрут планет».

### Task 7: Рисунки
**Files:** `art/{heroes,planets,rooms,items}`, `app/assets/{heroes,bg,rooms,items,caps}`
- [ ] Листы из чата персонажей, нарезка `slice_sprites.py`, фоны `prep_backgrounds.py`; тест: каждый путь из heroes.json, ship.json, planets.json существует; всё новое ≤ 6 МБ. Коммит «Рисунки: герои, комнаты, планеты».

### Task 8: Новость после урока и проверка
**Files:** Modify `app/js/steps/finish.js`, `app/js/ui/lesson-player.js`; Test `tests/lesson-player.test.mjs`
- [ ] Тест: после нового урока показана одна новость из `news`. Снимки всех комнат и карты на 1280×800 и 1024×600 просмотрены, ошибок консоли 0, `scene.mjs` «ВСЁ OK», `npm test`. Коммит «Корабль чинится после урока».

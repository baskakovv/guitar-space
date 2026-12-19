# 05. MoMix + планшет Xiaomi: гитара через интерфейс, звук приложения из динамиков планшета

Дата: 2026-12-18. Контекст: «Аккордий» (PWA, Chrome на Android-планшете Xiaomi, USB-C), слушает гитару через `getUserMedia` и сам играет звуки через Web Audio. Папа получил аудиоинтерфейс «MoMix» (точная модель не названа).

**Метки надёжности:**
- **[И]**: первичный источник открыт и прочитан, ссылка рядом.
- **[К]**: код Chromium (исходники на GitHub-зеркале, ветка main на дату проверки).
- **[Т]**: данные магазинов или агрегаторов, не производителя. Сверить по коробке.
- **[Г]**: моя гипотеза или вывод из источников.
- **[не подтверждено]**: первичного источника не нашёл.

---

## Простой ответ для папы

1. **Скорее всего, нет, не одним переключателем.** Когда к Android-планшету подключают USB-аудиоустройство, система сама отправляет на него и запись, и воспроизведение [И: [source.android.com](https://source.android.com/docs/core/audio/usb)]. Ни в документации Android, ни в справке Xiaomi я не нашёл настройки «микрофон с USB, а звук в динамик планшета» [не подтверждено].
2. **Из самой веб-страницы это тоже не обойти.** В Chrome для Android выбрать устройство вывода нельзя: список выходов там состоит из одного пункта «по умолчанию» [К].
3. **Что делать на практике:** наушники в гнездо MoMix. И гитара, и звук приложения идут в них, это штатный и самый предсказуемый вариант. Если ребёнку мешают наушники, можно включить в выход MoMix маленькую активную колонку, но тогда она играет и гитару, и приложение.
4. **Попробовать за 5 минут (проверка, не гарантия):** подключить MoMix, открыть приложение и посмотреть, куда пошёл звук. Если приложение не слышит гитару, смотрите раздел 3.
5. **Главное для приложения:** добавить выбор входа, индикатор уровня и калибровку задержки (раздел 5).

---

## 1. Что такое «MoMix»

Это бренд **JOYO**: серия MOMIX. На официальном сайте в разделе Interface три модели: MOMIX (portable mixer), MOMIX Pro (portable mixer) и MOMIX CAB (mini audio mixer) [И: [joyoaudio.com, серия](https://www.joyoaudio.com/product/86/)]. Какая именно у папы, неизвестно. Надпись на корпусе (MOMIX / MOMIX PRO / MOMIX CAB) решает вопрос.

| Модель | Гитарный вход | Выход на наушники / монитор | Мониторинг | Зарядка телефона | Источник |
|---|---|---|---|---|---|
| **MOMIX** | Да, 6,3 мм, 1 МОм, -20 дБВ; плюс микрофонный, инструментальный и линейный входы | Есть выход «Monitor» (0 дБВ) для наушников или усилителя | Есть: сигнал идёт в мониторный выход; стерео-выход на смартфон в реальном времени | Питается по USB-C 5 В, ток 50 мА; зарядки телефона **не нашёл** [не подтверждено] | [И: [joyoaudio.com/product/219](https://www.joyoaudio.com/product/219.html)] |
| **MOMIX Pro** | Да, 2 инструментальных входа и 1 стерео 6,35 мм; также 2 микрофонных (48 В) | 1 выход на наушники, 4 линейных выхода [Т] | Нулевая задержка мониторинга [Т] | Встроенный аккумулятор, может питать смартфон [И: [joyoaudio.com/product/249](https://www.joyoaudio.com/product/249.html)]; 2 разъёма OTG [Т: [Thomann](https://www.thomann.co.uk/joyo_momix_pro_portable_interface.htm)] | см. ссылки |
| **MOMIX CAB** | Да, 6,35 мм инструментальный [Т] | 3,5 мм наушники [Т] | Прямой мониторинг упоминается в названии лота Amazon [Т: [Amazon](https://www.amazon.com/JOYO-Interface-Recording-Lightning-Streaming/dp/B0CD288P3Q)]; сведения о регулировке противоречивы | Питается от телефона [Т] | Официальная страница: стерео-звук на телефон или ПК в реальном времени [И: [joyoaudio.com/product/272](https://www.joyoaudio.com/product/272.html)] |

Что не удалось подтвердить:
- Режим «только запись» (без воспроизведения с телефона на наушники интерфейса) ни для одной модели я первичным источником не подтвердил [не подтверждено]. Страницы Joyo показывают параметры во вкладках, которые не читаются, а ссылка на PDF-инструкцию MOMIX не отдаёт адрес файла.
- Режима loopback (приложение микшируется с гитарой в интерфейсе) у Joyo не нашёл [не подтверждено]. У MOMIX Pro по описанию есть режим «Center Cancel» для караоке, значит, звук телефона всё же поступает на устройство [Т].
- Разрядность и частота: MOMIX 48 кГц / 16 бит [И: joyoaudio.com/product/219]; Pro максимум 48 кГц / 16 бит [Т]. Версия USB в магазинах указана как 1.1 или 2.0, противоречие [Т].

---

## 2. Как Android направляет звук при подключении USB-аудио

- **Вход и выход уходят на USB вместе.** Документация Android: «Android detects a compatible USB digital audio peripheral, and automatically routes audio playback and capture appropriately» [И: [source.android.com, USB digital audio](https://source.android.com/docs/core/audio/usb)]. Пример политики там задаёт USB и как вход, и как выход.
- **Что поддерживает Android:** подмножество USB Audio Class 1; частоты 48, 44,1, 32, 24, 22,05, 16, 12, 11,025, 8 кГц [И: тот же источник]. Интерфейсы без драйверов (class compliant) должны работать, иначе возможны проблемы [И: там же, «Class compliance is critical»].
- **Единственный системный переключатель в документации** — «Disable USB audio routing» в параметрах разработчика, раздел Media: «disable automatic routing to external audio devices connected to a computer through a USB port. Automatic routing can interfere with apps that are USB-aware» [И: [developer.android.com, Developer options](https://developer.android.com/studio/debug/dev-options)]. Это выключатель, а не выбор «вход USB, выход динамик». Если включить его, Chrome, вероятно, тоже перестанет видеть гитару с USB [Г].
- **Разделение по приложениям.** В API Android есть выбор устройства для отдельных потоков (`AudioRecord.setPreferredDevice` и аналоги) и «устройство связи» `AudioManager.setCommunicationDevice` (с Android 12, API 31) [И: [AudioManager](https://developer.android.com/reference/android/media/AudioManager)]. Но это API для нативных приложений. Веб-страница ими не управляет.
- **Xiaomi, MIUI, HyperOS.** В официальной поддержке Xiaomi я не нашёл раздела о раздельном выборе USB-входа и выхода телефона. Нашёл только описание «Sound assistant» (громкость по приложениям) [Т: [mi.com](https://www.mi.com/my/support/article/KA-08490/)] [не подтверждено, что это решает задачу].
- **Проверить на устройстве.** Версию Android/HyperOS планшета и поведение с MoMix можно узнать только опытом. Никакого «HyperOS-способа» я придумывать не буду.

---

## 3. Что может веб-страница в Chrome для Android

### 3а. Выбор входа

- `enumerateDevices` и `getUserMedia({audio:{deviceId}})` в Chrome для Android поддерживаются [И: [MDN BCD, MediaDevices](https://github.com/mdn/browser-compat-data/blob/main/api/MediaDevices.json): enumerateDevices с Chrome 47, getUserMedia с Chrome 53 для Android зеркалят десктоп].
- **Но список входов на Android устроен по-другому, чем на компьютере.** В коде Chromium без особой функции «выбор устройства на каждый поток» (она включена только на «настольных» Android) список входов состоит из «синтетических» устройств: Speakerphone, Wired headset, Headset earpiece, Bluetooth headset, **USB audio** [К: [audio_manager_android.cc](https://github.com/chromium/chromium/blob/main/media/audio/android/audio_manager_android.cc), [CommunicationDeviceSelector.java](https://github.com/chromium/chromium/blob/main/media/base/android/java/src/org/chromium/media/CommunicationDeviceSelector.java)]. То есть USB-аудио, скорее всего, видно отдельным пунктом «USB audio» (на Android 12+ это реальные «устройства связи»), а не по названию модели [Г, сверить на планшете].
- **Выбор «по умолчанию»:** при выборе default Chrome берёт «самое уникальное» устройство: проводная гарнитура, затем USB, затем Bluetooth, затем динамик [К: CommunicationDeviceSelector.java]. Значит, с подключённым MoMix Chrome и без выбора, скорее всего, возьмёт его [Г].
- Для названий устройств нужен разрешённый микрофон: без него список ограничен «по умолчанию» [И: [MDN, enumerateDevices](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices)].
- Требуются разрешения `MODIFY_AUDIO_SETTINGS` и `RECORD_AUDIO`, иначе устройства связи не возвращаются [К: AudioManagerAndroid.java]. Для PWA в Chrome это обычно штатно, но [не подтверждено на конкретном планшете].

### 3б. Выбор выхода

| API | Chrome Android | Источник |
|---|---|---|
| `HTMLMediaElement.setSinkId` | **Нет.** «Not available due to a limitation in Android» ([crbug 41276355](https://crbug.com/41276355)); исходная причина: «the Android platform does not provide the ability to programmatically switch individual audio streams» | [И: [MDN BCD, HTMLMediaElement](https://github.com/mdn/browser-compat-data/blob/main/api/HTMLMediaElement.json); [blink-dev, 2015](https://groups.google.com/a/chromium.org/g/blink-dev/c/ELz4SxMwa0U)] |
| `AudioContext.setSinkId` | В базе MDN числится как «mirror Chrome 110», то есть заявлена. Но выбирать там нечего (см. ниже) | [И: [MDN BCD, AudioContext](https://github.com/mdn/browser-compat-data/blob/main/api/AudioContext.json); [Chrome blog](https://developer.chrome.com/blog/audiocontext-setsinkid); [Intent to Ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/mdOF67Z-hXc): «available on all platforms»] |
| `navigator.mediaDevices.selectAudioOutput()` | **Нет** (Chrome не реализовал; ждёт [crbug 372214870](https://crbug.com/372214870)) | [И: MDN BCD, MediaDevices] |

- **Почему выбирать нечего:** в Chromium на Android список выходов возвращает **только «default»**: «We've only returned "default" here for quite some time, relying on output device selection being controlled by input device selection». Комментарий в коде добавляет: другие пункты привели бы к тому, что пользователь «could set a different input and output device, which wouldn't actually work» [К: audio_manager_android.cc, `GetAudioOutputDeviceNames`]. Выбор для каждого потока отдельно включается только для «настольных» устройств с флагом `AAudioPerStreamDeviceSelection` (`is_desktop()`) [К там же]. Планшет Xiaomi, по-видимому, к ним не относится [Г].
- **Следствие [Г]:** выбор в Chrome «входа USB» устанавливает устройство связи на системном уровне, и вывод следует за ним. Отдельно «вход USB, выход динамик» через веб не задать.
- `chromestatus.com/feature/5190163462881280` (AudioContext.setSinkId) я открыл, но страница отдала только заголовок без данных. На caniuse поддержка Android-Chrome в поисковой выдаче указана как «156», но страницу прочитать не удалось [не подтверждено].

---

## 4. Практичные варианты для ребёнка

| Вариант | Как | Плюсы | Минусы |
|---|---|---|---|
| **A. Наушники в MoMix** | Гитара и наушники в интерфейс, интерфейс в планшет | Штатно; приложение (метроном, ноты) тоже идёт в USB-выход, ребёнок слышит всё вместе; нет обратной связи | Нужны детские наушники (громкость!); провода |
| **B. Колонка в выход MoMix** | Активная колонка (если у модели есть линейный/мониторный выход) | Слышит и папа | Микрофон интерфейса или гитарный звук может создать «звон» (обратная связь), если микрофон включён; колонка играет и гитару, и приложение |
| **C. Мониторить гитару в самом интерфейсе** | Включить прямой мониторинг (INPUT MONITOR у MOMIX, «zero-latency» у Pro) | Гитару слышно без задержки, чем бы ни играло приложение | Сигнал в мониторе не обрабатывается приложением; ощущения «в наушниках только гитара без метронома», если выход приложения не смешан в мониторе [не подтверждено] |
| **D. Ничего не подключать** | Играть по встроенному микрофону | Динамики планшета играют приложение | Это то, что было до MoMix: шум комнаты, динамик в микрофон. Не решает вопрос |
| **E. Bluetooth-колонка/наушники для приложения** | Беспроводной вывод, USB только на вход | [Г] Теоретически выход мог бы пойти по Bluetooth, но в Chromium для Android вывод следует за выбранным устройством связи, надёжность не подтверждена [не подтверждено] | Задержка Bluetooth для ритм-тренажёра слишком велика (число из первичного источника не искал) |

**Задержка.** В документации Android целевая круговая задержка для «pro audio» — 20 мс и менее, музыканты обычно хотят около 10 мс; для интерфейса по USB добавляется задержка USB-контроллеров [И: [Android audio latency](https://developer.android.com/ndk/guides/audio/audio-latency), [USB audio](https://source.android.com/docs/core/audio/usb)]. Конкретных цифр для планшета Xiaomi + MoMix нет, это нужно мерить [не подтверждено]. Для распознавания «попал в долю» (допуск ±100–150 мс, `01_tech.md` §2) такая задержка не критична, но метроном и вход надо калибровать вместе. Лучше всего задержка выходит, если приложение и гитара идут через один канал USB.

**Отключение обработки при линейном входе (гитара прямо в интерфейс).**
- `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`. На сигнале гитары эти «голосовые» фильтры мешают: режут сустейн, глушат тихие ноты, «качают» уровень [Г]. Если не задать значение, браузер решает сам [И: [MDN, echoCancellation](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/echoCancellation)]; `false` означает «без эхоподавления».
- **Связь с маршрутизацией [К]:** в Chromium для Android, если у входного потока включены любые эффекты, система переводится в режим «связи» (`MODE_IN_COMMUNICATION`); в режиме без эффектов («NO_EFFECTS») Chrome этого не делает («the user might have asked for a special mode where all audio input processing is disabled, and if that is the case we avoid changing the mode») [К: audio_manager_android.cc]. В режиме связи Android обычно меняет громкость и маршрут вывода (например, динамик «для разговора»), то есть выключение эффектов даёт два плюса: чище сигнал и меньше сюрпризов с выходом. Какие именно ограничения `getUserMedia` соответствуют «NO_EFFECTS», в коде я не проверял [не подтверждено].
- Для проверки: `track.getSettings()` покажет, какие значения браузер применил (проверять надо на планшете).

---

## 5. Что может сделать приложение само (рекомендации)

1. **Экран «Настройка звука».** Список входов из `enumerateDevices()` (после разрешения микрофона), выбор в `getUserMedia({audio:{deviceId:{exact}}})`, запоминание выбора. На Android ожидайте короткий список («Default», «USB audio», …) и подпись простым языком. Обновлять список по событию `devicechange` [И: MDN, enumerateDevices]. Пока выбранный вход не подтверждён, не обещать ребёнку «слышу гитару».
2. **Выход не выбирать, а объяснять.** Не показывать ребёнку выбор выхода на Android: все выходы кроме «default» недоступны [К]. Вместо этого подсказка папе: «Звук приложения идёт туда же, куда и гитара». Проверка `"setSinkId" in AudioContext.prototype` не гарантирует работу на планшете: перед использованием проверять список выходов, а не только наличие метода.
3. **Индикатор уровня и проверка сигнала.** Полоса уровня RMS/пик в реальном времени; текст «тишина», «слишком тихо», «слишком громко (срезается)». Это быстро отличит «выбран не тот вход» от «гитара не играет».
4. **Калибровка задержки.** Короткий щелчок метронома, который ловится входом (если гитара и приложение на одном выходе, нужен «проводной» тест): замерить интервал и вычесть его из окна допуска. Показывать цифру в миллисекундах только папе. Для разных конфигураций (встроенный микрофон, USB) хранить калибровку отдельно.
5. **Предупреждение про обратную связь.** Если выбран встроенный микрофон, а вывод в динамик планшета, звук приложения попадёт в микрофон; нужна подсказка «наушники или MoMix».
6. **Тест после подключения.** Кнопка «Проверить гитару»: сыграй струну, увидишь полоску. Затем «Проверить звук»: услышишь щелчок, если нет, значит, звук ушёл не туда (колонка/наушники интерфейса).
7. **Отключить голосовую обработку при гитаре** (раздел 4), но включать опцию «встроенный микрофон» как запасной вариант с другим допуском.

---

## Открытые вопросы (проверить на планшете за вечер)

1. Какая именно модель (надпись на корпусе)?
2. Видит ли Chrome вход «USB audio» и работает ли метроном в наушниках интерфейса?
3. Куда идёт звук приложения при включённом микрофоне с `echoCancellation: false` и с `true`?
4. Поменяется ли что-то при включении «Disable USB audio routing» (после этого ожидаемо исчезнет и вход) [Г].
5. Какая реальная задержка (замер приложением).

---

## Источники

Первичные (производитель, Android, W3C/MDN, Chromium):
- JOYO, серия MOMIX: https://www.joyoaudio.com/product/86/
- JOYO MOMIX: https://www.joyoaudio.com/product/219.html
- JOYO MOMIX Pro: https://www.joyoaudio.com/product/249.html
- JOYO MOMIX CAB: https://www.joyoaudio.com/product/272.html
- Android, USB digital audio: https://source.android.com/docs/core/audio/usb
- Android, Developer options (Disable USB audio routing): https://developer.android.com/studio/debug/dev-options
- Android, AudioManager: https://developer.android.com/reference/android/media/AudioManager
- Android, audio latency: https://developer.android.com/ndk/guides/audio/audio-latency
- MDN BCD, AudioContext: https://github.com/mdn/browser-compat-data/blob/main/api/AudioContext.json
- MDN BCD, HTMLMediaElement: https://github.com/mdn/browser-compat-data/blob/main/api/HTMLMediaElement.json
- MDN BCD, MediaDevices: https://github.com/mdn/browser-compat-data/blob/main/api/MediaDevices.json
- MDN, AudioContext.setSinkId: https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId
- MDN, enumerateDevices: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices
- MDN, echoCancellation: https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/echoCancellation
- Chrome blog, AudioContext.setSinkId: https://developer.chrome.com/blog/audiocontext-setsinkid
- blink-dev, Intent to Ship: Audio Output Devices API (2015): https://groups.google.com/a/chromium.org/g/blink-dev/c/ELz4SxMwa0U
- blink-dev, Intent to Ship: AudioContext.setSinkId(): https://groups.google.com/a/chromium.org/g/blink-dev/c/mdOF67Z-hXc
- Chromium, audio_manager_android.cc: https://github.com/chromium/chromium/blob/main/media/audio/android/audio_manager_android.cc
- Chromium, AudioManagerAndroid.java: https://github.com/chromium/chromium/blob/main/media/base/android/java/src/org/chromium/media/AudioManagerAndroid.java
- Chromium, CommunicationDeviceSelector.java (и PostS/PreS): https://github.com/chromium/chromium/blob/main/media/base/android/java/src/org/chromium/media/CommunicationDeviceSelector.java

Вторичные (магазины, агрегаторы):
- Thomann, MOMIX Pro: https://www.thomann.co.uk/joyo_momix_pro_portable_interface.htm
- Amazon, MOMIX CAB: https://www.amazon.com/JOYO-Interface-Recording-Lightning-Streaming/dp/B0CD288P3Q
- Xiaomi, Sound assistant: https://www.mi.com/my/support/article/KA-08490/
- manuals.plus, device.report (инструкции MOMIX): страницы отдали 403, содержание взято только из сниппетов поиска, не использовал как основание.

Не открылись: crbug 41276355 (требует входа), chromestatus 5190163462881280 (пустая страница), PDF-инструкции Joyo.

---

## Дополнение 19.12: тюнер не двигался со звуковой картой

- **Номер карты в Chrome на Android постоянный** [К: [CommunicationDeviceSelector.java](https://github.com/chromium/chromium/blob/main/media/base/android/java/src/org/chromium/media/CommunicationDeviceSelector.java)]: вне «настольного» Android вход «USB audio» всегда устройство № 4, а на сайт уходит его хеш с солью сайта. Значит, сохранённый выбор карты не «устаревает». Но если карты нет в момент запуска игры (ещё не вставлена или не определилась), `getUserMedia` с её id не проходит, и игра слушает микрофон по умолчанию (`fallback`).
- **Без эха фильтр не сходится никогда** (проверено на ядре `core/aec.js`): пока он не сошёлся и звучит приложение, оценка эха равна всему сигналу, запас 0 дБ, и ноты не проходят. Шаги уроков в этом случае через 1,5 с переходят на сырой микрофон (`listening`), а тюнер до 19.12 этого не делал.
- **Что сделано:** тюнер слушает так же, как шаги уроков (`holdListening`). Микрофон сам переходит на карту, когда она появляется (`devicechange` в режиме `fallback`). Если дорожка кончилась (карту выдернули), микрофон открывается заново.

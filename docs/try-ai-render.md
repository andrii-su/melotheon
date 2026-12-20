# Спробувати AI-рендер на Mac: чекліст

Для MacBook на Apple Silicon (M1–M4), macOS 13.3 або новіша. Потрібно
близько 8 ГБ вільного місця і 15–30 хвилин (здебільшого це завантаження
моделі, 6.2 ГБ). Деталі: [local-render.md](local-render.md).

Якщо крок не вдався, не йдіть далі: надішліть те, що вказано в кінці.

Коротко: `make setup` (усе встановити, можна перезапускати), `make dev`
(застосунок разом із рушієм рендера), `make doctor` (перевірити все).
`make` входить до Xcode Command Line Tools: якщо macOS пропонує їх
встановити, погодьтесь (або `xcode-select --install`).

## 1. Свіжий код і залежності

```sh
cd melotheon && git pull    # або: gh repo clone andrii-su/melotheon
node --version              # має бути v22.18 або новіша (v24 теж добре)
```

Очікується: `node --version` показує `v22.18.x` або вище. Якщо Node старіший:
`brew install node@24`.

## 2. Що зробить установка (нічого не змінює)

```sh
npm ci && scripts/setup-render-mac.sh --dry-run
```

Очікується: `platform darwin-arm64`, рядок `memory … GB`, рядок
`disk: … to download, … free` і план із чотирьох пунктів (audio.cpp,
ваги ACE-Step, конфіг, тестовий рендер). Попередження `wants 16 GB of
memory` на Mac із 8 ГБ — нормально, але рендер буде повільним.

## 3. Установка

```sh
make setup                  # або з вибором ваг: make setup MODEL=bf16
```

Спершу `npm ci` (рядок `added … packages`), потім шість кроків `==> [1/6]` … `==> [6/6]`:

- `[2/6]` друкує версію audio.cpp і пристрій Metal (`--list-devices`);
- `[3/6]` завантажує ваги (можна перервати Ctrl-C і запустити знову: продовжить);
- `[5/6]` — швидкий doctor, усе `PASS` (можливе `WARN` про пам'ять);
- `[6/6]` — `Rendered 10 s of audio in … s`. Перший раз 1–3 хвилини (модель завантажується в пам'ять).

Тестовий результат можна послухати: `open ~/Library/Caches/melotheon/check/check-render.wav`.
При помилці скрипт пише `FAILED at step N/6 (…)` і що робити.

## 4. Перевірка всього разом

```sh
make doctor
```

Очікується: `PASS` для Node.js, Engine config, audio.cpp binary, audio.cpp
runs, Backend (metal), Model weights, Model sha256 (хешування 6 ГБ займає
~20 с). `FAIL  Companion: nothing answers` на цьому кроці — нормально: його
запускає наступний крок.

## 5. Запуск застосунку

```sh
make dev
```

Очікується в терміналі: `[companion] Melotheon render companion on
http://127.0.0.1:7311 (audio.cpp, metal)` і `[companion] Ready: ACE-Step 1.5
turbo (q8)`. Відкрийте http://127.0.0.1:1420. У боковій панелі блок
**Local AI render** пише `Local engine ready: …` (до 5 секунд після
запуску). Якщо ні — там видно, яка перевірка не пройшла, і команду **Fix**
з кнопкою Copy.

Якщо застосунок запущено звичайним `npm run dev`, рушій не стартує сам:
натисніть **Start engine** у блоці **Local AI render**. Там же видно стан,
помилку і **Engine log**; **Stop engine** зупиняє рушій.

**Модель і пам'ять.** У блоці **Local AI render** розгорніть *Model and
memory*: видно пам'ять цього Mac, бюджет пам'яті (запропоновано 3/4) і
обидва файли ваг — q8 (~13 ГБ під час рендера, найшвидший, 6.2 ГБ) і bf16
(~17 ГБ, приблизно в 1.5 раза повільніший, 10.1 ГБ). Запропоновано
найбільший, що вміщується в бюджет. **Save** зберігає вибір; якщо ці ваги
ще не завантажені, з'явиться команда (наприклад
`scripts/setup-render-mac.sh --model bf16`) — виконайте її або
`make setup`, вона візьме збережений вибір. Пам'ять і швидкість — оцінки.

## 6. Чернетка і prompt

1. Виберіть жанр на мапі жанрів і настрій; вимкніть **Evolve endlessly**.
   Для першої спроби поставте **Length** 16–32 такти (рендер коротшого
   треку швидший).
2. Натисніть **Play** і послухайте; кожен Play — новий риф. Сподобався —
   **Keep this riff**.
3. У панелі **07 / Compare** натисніть **Record draft**: трек грає один раз у
   реальному часі, далі з'являється хвилевий графік **A · Draft**.
   **Download WAV** зберігає чернетку.
4. Під **B · Render**, у блоці **AI render**, prompt уже складено з жанрів,
   настрою, темпу і тональності. Його можна змінити (англійською;
   **↺ from the draft** повертає автоматичний). **Seed** — інше число дає
   інший варіант.

## 7. AI-рендер

1. Виберіть **Close to draft** (тримається ритму і гармонії чернетки) або
   **Freer** (вільніше).
2. Натисніть **AI render**. Рядок під кнопкою показує етап: *Preparing the
   draft…* → *Sending the draft to the AI engine…* → *Rendering 42% · 1 min
   15 s so far · about 1 min 44 s left* → *Loading the result…*. Перший
   рендер після запуску довший: модель завантажується в пам'ять.
3. **Cancel** зупиняє рендер (і рушій теж); з'явиться *Render cancelled.*
4. Готово: під **B · Render** хвилевий графік і як його зроблено (модель,
   пресет, prompt, seed, налаштування).

## 8. Порівняння

1. Під треками **Play**; **A · Draft** / **B · Render** перемикають трек у тому
   самому місці. Клік по хвилевому графіку або повзунок — перейти.
2. Нижче з'являться відсотки схожості: **Rhythm**, **Harmony**, **Key**,
   **Beat**. Для **Close to draft** очікується ритм і гармонія близько
   90–99%; для зовсім іншої музики ритм 1–8%, гармонія 53–59%.
3. Не сподобалось — змініть prompt, seed або пресет і знову **AI render**.

## 9. Експорт і імпорт результату

1. Під **B · Render**: **Download audio** зберігає рендер (WAV, назва на
   кшталт `lo-fi-in-d-dorian-close-to-draft-42.wav`), **Download settings** —
   файл `.json` з тією ж назвою (модель, prompt, seed, схожість). Chrome
   може спитати дозвіл завантажити кілька файлів — дозвольте.
2. Щоб відкрити його пізніше: **Record draft** тієї самої чернетки (або без
   неї), потім перетягніть **обидва** файли (WAV і `.json`) на **B · Render**
   або **Choose files**. Під графіком знову видно модель, prompt і seed.
   Так само можна імпортувати WAV, MP3 або FLAC з іншої програми.

## Якщо щось пішло не так

Спершу `make doctor`: кожна перевірка пише `PASS`, `WARN` або `FAIL`, а
під `FAIL` — рядок `fix:` з командою. Найчастіше:

| Що бачите | Що зробити |
|-----------|------------|
| `FAIL Node.js … cannot run the companion` | `brew install node@24`, потім новий термінал і `make setup` |
| `FAIL Engine config: No render engine configured` | `make setup` |
| `FAIL audio.cpp binary` або `audio.cpp runs: … built for another CPU` | `make setup` (перезавантажить рушій) |
| `FAIL audio.cpp runs: macOS stopped …` (карантин / підпис) | виконайте команду з `fix:` (`xattr -dr com.apple.quarantine … && codesign …`) |
| `FAIL Model weights: … is … bytes, expected …` або `Model sha256 … does not match` | файл пошкоджений: команда з `fix:` (`rm …` і `scripts/setup-render-mac.sh`) |
| `WARN Memory: … GB is recommended` | закрийте великі програми перед рендером; у *Model and memory* залиште q8 |
| `WARN Backend: --list-devices did not mention metal` | надішліть вивід (див. нижче): рендер може йти на CPU і бути дуже повільним |
| `FAIL Companion: nothing answers` | рушій не запущено: `make dev` або **Start engine** |
| `FAIL Companion: … does not allow the app at …` | відкривайте застосунок за адресою з `make dev` (http://127.0.0.1:1420) |
| `FAIL Companion engine` | текст і `fix:` поруч кажуть, що саме; після виправлення **Check again** у блоці **Local AI render** |
| `FAILED at step N/6` у `make setup` | виконайте, що написано під ним, і знову `make setup` (продовжить із того самого місця) |

Повідомлення в застосунку під **AI render**:

| Повідомлення | Що зробити |
|--------------|------------|
| *The AI engine stopped or is not running* | **Start engine** (або перезапустіть `make dev`), дочекайтесь *ready*, знову **AI render** |
| *The Mac ran out of memory for the AI model* | закрийте браузери з багатьма вкладками, IDE, ігри; коротша чернетка |
| *The disk is full* | звільніть кілька ГБ |
| *The AI model file could not be read* | `make doctor`, виконайте `fix:` |
| *The AI engine stopped with an error* | ще раз; якщо повторюється — `make doctor` і надішліть **Details** та **Engine log** |

## Якщо щось не вдалося, надішліть

1. Номер кроку і **весь** вивід терміналу цього кроку (від команди до кінця).
2. `npm run render-doctor -- --json > doctor.json` і файл `doctor.json`.
3. `sw_vers; uname -m; sysctl -n hw.memsize` (версія macOS, процесор, пам'ять).
4. Для кроків 5–9: скриншот блоку **Local AI render** (розгорніть **Engine log**) і рядки `[companion]` з терміналу `make dev`.

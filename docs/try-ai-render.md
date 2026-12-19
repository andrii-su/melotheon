# Спробувати AI-рендер на Mac: чекліст

Для MacBook на Apple Silicon (M1–M4), macOS 13.3 або новіша. Потрібно
близько 8 ГБ вільного місця і 15–30 хвилин (здебільшого це завантаження
моделі, 6.2 ГБ). Деталі: [local-render.md](local-render.md).

Якщо крок не вдався, не йдіть далі: надішліть те, що вказано в кінці.

## 1. Свіжий код і залежності

```sh
cd melotheon && git pull    # або: gh repo clone andrii-su/melotheon
node --version              # має бути v22.18 або новіша (v24 теж добре)
npm ci
```

Очікується: `node --version` показує `v22.18.x` або вище; `npm ci`
закінчується рядком `added … packages`. Якщо Node старіший:
`brew install node@24`.

## 2. Що зробить установка (нічого не змінює)

```sh
scripts/setup-render-mac.sh --dry-run
```

Очікується: `platform darwin-arm64`, рядок `memory … GB`, рядок
`disk: … to download, … free` і план із чотирьох пунктів (audio.cpp,
ваги ACE-Step, конфіг, тестовий рендер). Попередження `wants 16 GB of
memory` на Mac із 8 ГБ — нормально, але рендер буде повільним.

## 3. Установка

```sh
scripts/setup-render-mac.sh
```

Очікується шість кроків `==> [1/6]` … `==> [6/6]`:

- `[2/6]` друкує версію audio.cpp і пристрій Metal (`--list-devices`);
- `[3/6]` завантажує ваги (можна перервати Ctrl-C і запустити знову: продовжить);
- `[5/6]` — швидкий doctor, усе `PASS` (можливе `WARN` про пам'ять);
- `[6/6]` — `Rendered 10 s of audio in … s`. Перший раз 1–3 хвилини (модель завантажується в пам'ять).

Тестовий результат можна послухати: `open ~/Library/Caches/melotheon/check/check-render.wav`.
При помилці скрипт пише `FAILED at step N/6 (…)` і що робити.

## 4. Перевірка всього разом

```sh
npm run render-doctor
```

Очікується: `PASS` для Node.js, Engine config, audio.cpp binary, audio.cpp
runs, Backend (metal), Model weights, Model sha256 (хешування 6 ГБ займає
~20 с). `FAIL  Companion: nothing answers` на цьому кроці — нормально: його
запускає наступний крок.

## 5. Запуск застосунку

```sh
npm run dev
```

Очікується в терміналі: `[companion] Melotheon render companion on
http://127.0.0.1:7311 (audio.cpp, metal)` і `[companion] Ready: ACE-Step 1.5
turbo (q8)`. Відкрийте http://127.0.0.1:1420. У боковій панелі блок
**Local AI render** пише `Local engine ready: …` (до 5 секунд після
запуску). Якщо ні — там видно, яка перевірка не пройшла, і команду **Fix**
з кнопкою Copy.

## 6. Рендер

1. Виберіть жанр і настрій, вимкніть "Evolve endlessly".
2. У панелі **07 / Compare** натисніть **Record draft**: трек грає один раз у реальному часі.
3. Під "B · Render" виберіть **Close to draft**, за потреби змініть prompt, натисніть **AI render**.
4. Очікується прогрес із часом, що лишився; потім хвилевий графік B. Перемикайте **A · Draft** / **B · Render** під час відтворення.

Для першої спроби достатньо короткого треку (16–32 такти).

## Якщо щось не вдалося, надішліть

1. Номер кроку і **весь** вивід терміналу цього кроку (від команди до кінця).
2. `npm run render-doctor -- --json > doctor.json` і файл `doctor.json`.
3. `sw_vers; uname -m; sysctl -n hw.memsize` (версія macOS, процесор, пам'ять).
4. Для кроків 5–6: скриншот блоку **Local AI render** і рядки `[companion]` з терміналу `npm run dev`.

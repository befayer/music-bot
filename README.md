# Music — плеер официальной музыки в Telegram

Mini app для бота [@befayer_music_bot](https://t.me/befayer_music_bot): каталог артистов, альбомы, синглы, концерты, поиск,
«Моя музыка» (лайки хранятся в Telegram у каждого пользователя), очередь, перемешивание, повтор.

- **Каталог** — Deezer API: дискография, обложки, пометки explicit. Запиканные (edited/clean) версии отбрасываются,
  из двух изданий релиза остаётся оригинальное.
- **Звук** — загруженный аудиофайл со статического хостинга (AAC 256); либо полная версия со своего сервера
  (HLS, AAC 256/128), если он настроен; иначе полная версия с YouTube
  (если найдена) или 30-секундный фрагмент Deezer. Источники — в `src/sources.ts`.
- **Сервер** — Docker Compose: PostgreSQL, API, очередь обработки, закрытое S3-хранилище и отдельные резервные копии.
  Установка и эксплуатация — [docs/server.md](docs/server.md), покупки и бюджет — [docs/deployment-budget.md](docs/deployment-budget.md).
  Формат аудио — [docs/audio-storage.md](docs/audio-storage.md).

Ограничения YouTube: плеер должен быть виден (не меньше 200×200), поэтому при полной версии над мини-плеером
показывается видео; на телефоне звук останавливается, когда Telegram свёрнут или экран заблокирован.

## Разработка

```bash
pnpm install
pnpm dev            # http://localhost:5180
pnpm catalog        # пересобрать public/catalog.json (артисты — data/artists.json)
```

Добавить артиста: дописать его в `data/artists.json` (id ищется на `https://api.deezer.com/search/artist?q=…`,
`youtubeTopicChannels` — идентификаторы его официальных Topic-каналов), затем `pnpm catalog`.

### Полные треки без сервера

10 загруженных песен доступны на главной в разделе «Полные треки». Аудио хранится в `public/audio/`:
AAC 256 кбит/с в `.m4a`, один файл на запись. «Кинолента» на двух релизах использует один файл.
FLAC-оригиналы остаются локально в `storage/masters/`.

Привязки файлов и резервные метаданные релизов находятся в `data/static-audio.json`. Сборка проверяет файлы
и добавляет ссылки в `public/catalog.json`; `pnpm catalog` тоже сохраняет эти записи и привязки.
Для публикации достаточно `pnpm run release`: база, Docker и отдельный сервер не нужны.
Файлы на GitHub Pages публичны и доступны по прямым ссылкам; ограничение `ALLOWED_USERS` к ним не применяется.

### Полные версии с YouTube

1. [console.cloud.google.com](https://console.cloud.google.com) → создать проект → «APIs & Services» → «Enable APIs» →
   **YouTube Data API v3** → Enable.
2. «Credentials» → «Create credentials» → **API key**. Вписать в `.env` как `YOUTUBE_API_KEY`.
3. `pnpm catalog`. Бесплатной квоты хватает примерно на 100 песен в день — найденное кешируется в
   `data/youtube-cache.json`, так что просто запускай раз в день, пока не найдётся всё.
4. Неверное совпадение или ненайденная песня — поправить руками в `data/youtube-overrides.json`:
   `{ "<id трека Deezer>": "<id видео YouTube>" }` (или `null`, чтобы оставить фрагмент).

## Публикация (GitHub Pages)

Приложение живёт на **https://befayer.github.io/music-bot/**. Выложить новую версию (после правок или `pnpm catalog`):

```bash
pnpm run release
```

Скрипт собирает приложение и публикует `dist/` в ветку `gh-pages`; GitHub обновляет сайт за минуту-две.

Если адрес поменялся — вписать его в `.env` как `APP_URL` и выполнить `pnpm bot:setup`
(кнопка «Слушать» и описание бота).

Необязательно: @BotFather → `/mybots` → бот → Bot Settings → Configure Mini App → Enable Mini App → тот же адрес.
Тогда в профиле бота появится кнопка «Открыть» и ссылка `https://t.me/befayer_music_bot?startapp`.

### Ответ на /start (по желанию)

GitHub Pages отдаёт только статические файлы, поэтому бот на сообщения не отвечает — кнопка «Слушать» работает и без этого.
Если нужен ответ на /start, функция `functions/telegram.ts` готова для Cloudflare Pages: задать там переменные
`TELEGRAM_BOT_TOKEN`, `WEBHOOK_SECRET`, `APP_URL` и запустить `pnpm bot:setup` с `WEBHOOK_SECRET` в `.env`.

Ссылки на конкретный релиз: `https://t.me/befayer_music_bot?startapp=album_<id>` (или `artist_<id>`).

## Права

Каталог и фрагменты — Deezer, полные версии — загруженные аудиофайлы или официальный YouTube. Все права принадлежат
правообладателям. Полные треки со своего сервера можно открывать другим людям только по договору с правообладателем;
до этого — `ALLOWED_USERS` (см. [docs/server.md](docs/server.md)).

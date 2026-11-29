# Свой сервер: полные треки

Всё запускается на одном сервере командой `docker compose up -d --build`:

| Контейнер | Что делает |
|---|---|
| `caddy` | HTTPS (сертификат Let's Encrypt — автоматически), раздаёт запросы: `/api/*` → api, остальное → web |
| `web` | nginx: само приложение и аудиофайлы `/media/*` — только по подписанной ссылке (`secure_link`) |
| `api` | Node: каталог, проверка пользователя Telegram, выдача ссылок на треки, учёт прослушиваний; внутри есть ffmpeg для загрузки треков |
| `db` | PostgreSQL 17: каталог, файлы треков, пользователи, прослушивания |

Данные на диске сервера:

```
storage/import/    ← сюда кладёшь новые треки (FLAC/WAV/MP3…)
storage/masters/   ← оригиналы как есть, наружу не отдаются
storage/media/     ← HLS для плеера: AAC 256 + 128 кбит/с
```

Схема хранения и почему так — в [audio-storage.md](audio-storage.md).

## Что нужно сначала

1. **Сервер (VPS) в России** — Timeweb Cloud, Selectel или VK Cloud. Ubuntu 24.04, 2 ядра, 4 ГБ памяти,
   диск 80–100 ГБ, безлимитный трафик или хотя бы 1 ТБ. Около 500–1000 ₽ в месяц.
2. **Домен** — например `music-что-то.ru` (reg.ru, nic.ru, около 200 ₽ в год). В настройках DNS — запись `A`
   на IP сервера. Можно поддомен уже существующего домена.
3. **Docker на сервере:** `curl -fsSL https://get.docker.com | sh`.
4. **Файлы треков.** Лучше FLAC или WAV; MP3 320 тоже примется, но из сжатого хорошего качества уже не получить.
   Чтобы трек сам нашёл своё место в каталоге, нужны теги: название (и желательно альбом) или ISRC.
   Если тегов нет — в начале имени файла можно поставить id трека Deezer: `4159509402 - Если я буду танцевать.flac`.
5. **Права на треки.** Бот публичный: всё, что лежит на сервере, услышит любой, кто его откроет. Пока нет договора
   с правообладателем, оставь полные треки только себе — `ALLOWED_USERS=<твой id в Telegram>`, остальные услышат фрагмент.

## Установка

На сервере:

```bash
git clone https://github.com/befayer/music-bot.git && cd music-bot
cp .env.example .env
nano .env
```

В `.env` заполнить:

- `TELEGRAM_BOT_TOKEN` — токен бота;
- `SITE_ADDRESS` — домен, например `music.example.ru`;
- `POSTGRES_PASSWORD`, `STREAM_SECRET`, `MEDIA_SECRET` — случайные строки, по одной на каждую:
  `openssl rand -hex 32`;
- `ALLOWED_USERS` — свой id в Telegram (узнать: @userinfobot), пока прав на треки нет.

Запуск и каталог:

```bash
docker compose up -d --build
docker compose exec api node --import tsx server/import-catalog.ts
```

Проверка: `https://<домен>/api/health` отвечает `{"ok":true}`, а `https://<домен>/` открывает приложение.

## Загрузка треков

С компьютера на сервер:

```bash
rsync -av --progress ~/Music/Баста/ root@<IP-сервера>:music-bot/storage/import/
```

На сервере — сначала посмотреть, что с чем сопоставится, ничего не меняя:

```bash
docker compose exec api node --import tsx server/ingest.ts /srv/import --dry-run
```

Потом загрузить по-настоящему:

```bash
docker compose exec api node --import tsx server/ingest.ts /srv/import
```

Что делает загрузка с каждым файлом:

1. Находит трек в каталоге — по id в имени файла, по ISRC или по названию и длительности (± 3 с).
2. Копирует оригинал в `storage/masters`, меряет громкость (LUFS) и пик.
3. Кодирует AAC 256 и 128 кбит/с в HLS (`storage/media`).
4. Отмечает трек в базе как готовый. Плеер сразу играет полную версию, значок «30 с» пропадает.

Если файл не найден в каталоге или его длительность больше чем на 10 с отличается от каталожной (другая версия,
концертная, запиканная), он пропускается — в конце печатается список с причинами. Если уверен, что всё верно:
`--id <id трека>` или `--force`. Повторная загрузка того же файла ничего не перекодирует.
После успешной загрузки папку `storage/import` можно очистить.

## Переключить бота на сервер

На своём компьютере в `.env` записать `APP_URL=https://<домен>/` и выполнить:

```bash
pnpm bot:setup
```

Кнопка «Слушать» откроет приложение с сервера. GitHub Pages можно оставить — там будет версия с фрагментами.

## Обновления

- **Код:** `git pull && docker compose up -d --build`.
- **Каталог** (новые релизы): локально `pnpm catalog`, закоммитить `public/catalog.json`, затем на сервере
  `git pull && docker compose up -d --build api && docker compose exec api node --import tsx server/import-catalog.ts`.
- **Бэкап:** база — `docker compose exec db pg_dump -U music music > backup.sql`, файлы — папка `storage/masters`
  (из неё `media` можно пересобрать).

## Статистика

```bash
docker compose exec db psql -U music music
```

```sql
-- топ треков за 30 дней (засчитываем от 30 секунд)
select t.title, count(*) from plays p join tracks t on t.id = p.track_id
where p.started_at > now() - interval '30 days' and p.seconds >= 30 group by 1 order by 2 desc limit 20;

-- сколько треков с полной версией
select status, count(*) from tracks group by 1;
```

## Локальная разработка

```bash
cp .env.example .env.local   # SITE_ADDRESS=:80, HTTP_PORT=8088, DB_PORT=55432, ALLOW_ANON=1 и секреты
docker compose --env-file .env.local -p music-local up -d --build
pnpm exec tsx --env-file=.env.local server/import-catalog.ts
pnpm exec tsx --env-file=.env.local server/ingest.ts storage/import
open http://localhost:8088
```

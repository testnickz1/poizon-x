# POIZON X — Telegram Mini App логистики из Китая

Выкуп товаров по ссылке (Taobao, Tmall, 1688, Weidian, Pinduoduo, JD, Poizon), приём посылок на складе в Китае под личным номером клиента и отправка в РФ. Все данные о заказах и статусах вносит менеджер в админке.

Стек: Next.js 14 (App Router, Server Actions), TypeScript, Supabase (Postgres + Storage), JWT-сессии (`jose`), Telegram Bot API, хостинг Vercel.

## 1. Supabase

1. Создайте проект на [supabase.com](https://supabase.com).
2. **SQL Editor** → вставьте содержимое `supabase/schema.sql` → Run. Файл идемпотентный, его можно запускать повторно. Он создаёт таблицы, функцию `apply_tx`, настройки по умолчанию, включает RLS (без политик — anon-ключ ничего не видит) и создаёт публичный бакет `photos`.
3. **Project Settings → API**: возьмите `Project URL` (`SUPABASE_URL`) и ключ `service_role` (`SUPABASE_SERVICE_ROLE_KEY`). Ключ `service_role` — секрет, используется только на сервере.

## 2. Бот в BotFather

1. `/newbot` → получите токен (`TELEGRAM_BOT_TOKEN`) и username (`TELEGRAM_BOT_USERNAME`, без `@`).
2. После деплоя: `/newapp` (или `/mybots` → Bot Settings → Configure Mini App) → укажите URL `https://<project>.vercel.app/login`.
3. (Опционально) создайте чат менеджеров, добавьте туда бота и возьмите ID чата в `TELEGRAM_STAFF_CHAT_ID`.

## 3. Переменные окружения

Скопируйте `.env.example` в `.env.local` и заполните:

| Переменная | Описание |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | из Supabase |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | из BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | любая случайная строка |
| `TELEGRAM_STAFF_CHAT_ID` | ID чата менеджеров, можно несколько через запятую (узнать ID: написать боту `/id`, в группе тоже). Пусто — уведомления с кнопкой-ссылкой на заказ получат менеджеры и админы с привязанным Telegram |
| `NEXT_PUBLIC_APP_URL` | `https://<project>.vercel.app` |
| `NEXT_PUBLIC_BRAND_NAME` | название бренда (по умолчанию `POIZON X`) |
| `NEXT_PUBLIC_CLIENT_PREFIX` | префикс личного номера (`PX` → `PX-100001`) |
| `NEXT_PUBLIC_MANAGER` | ссылка `https://t.me/...` на менеджера: кнопка «Поддержка» (она же «Написать менеджеру») |
| `NEXT_PUBLIC_CHANNEL` | ссылка `https://t.me/...` на канал |

## 4. GitHub

```bash
git init            # если ещё не сделано
git add -A && git commit -m "init"
gh repo create poizon-x --private --source=. --push
```

Без `gh`: создайте пустой приватный репозиторий на github.com, затем

```bash
git remote add origin https://github.com/<user>/poizon-x.git
git branch -M main
git push -u origin main
```

## 5. Vercel

Через CLI:

```bash
npm i -g vercel
vercel link
# добавьте все переменные из раздела 3 (vercel env add NAME production)
vercel --prod
```

Или импортируйте репозиторий на [vercel.com/new](https://vercel.com/new) и заполните Environment Variables. Лимит тела server action — 4 МБ (`next.config.mjs`); лимит Vercel около 4.5 МБ, поэтому загружайте фото небольшими пачками.

## 5а. Netlify (рабочий вариант)

Проект развёрнут на Netlify: https://poizon-x-cargo.netlify.app (репозиторий testnickz1/poizon-x, ветка main, автодеплой на каждый коммит).

- Переменные окружения: Project configuration → Environment variables → Import from a .env file. Адрес приложения: NEXT_PUBLIC_APP_URL=https://poizon-x-cargo.netlify.app. После изменения переменных запустите Deploys → Trigger deploy → Deploy project without cache (NEXT_PUBLIC_* вшиваются при сборке).
- Новые проекты Netlify приватные по умолчанию: нажмите Make public, иначе Telegram не откроет приложение.
- Сканер секретов Netlify блокирует сборку, если публичные значения (название бренда и т. п.) совпадают с переменными. Список исключений лежит в netlify.toml (SECRETS_SCAN_OMIT_KEYS); при добавлении новой публичной переменной внесите её туда.

## 6. Включение бота

После деплоя один раз откройте в браузере:

```
https://<project>.vercel.app/api/bot/setup?key=<TELEGRAM_WEBHOOK_SECRET>
```

Это вызывает `setWebhook` (с секретным токеном), `setChatMenuButton` и `setMyCommands`. Если сменили домен — вызовите снова. Затем напишите боту `/start`.

## 7. Первый админ

Зарегистрируйтесь в приложении (получите личный номер, например `100001`) и в Supabase SQL Editor выполните:

```sql
update users set role='admin' where client_no=100001;
```

Менеджеры назначаются в админке: **Клиенты → клиент → Роль** (только admin). Админка доступна по `/admin` и кнопкой «Админка» во вкладке «Ещё».

## 8. Локальный запуск

```bash
npm install
cp .env.example .env.local   # заполнить
npm run dev
```

Cookie сессии ставится с `Secure; SameSite=None` (нужно для открытия во фрейме Telegram), поэтому вход работает на `localhost` и по HTTPS. Для проверки внутри Telegram нужен публичный HTTPS-адрес (деплой или туннель, например `cloudflared`/`ngrok`). Telegram-вход (`initData`) работает только внутри Telegram; вход по почте — везде.

```bash
npm run typecheck
npm run build
```

## Устройство

- `src/lib` — `db` (service_role), `session`/`auth` (JWT + bcrypt), `telegram` (проверка `initData`), `ledger` (**любое** изменение баланса идёт через SQL-функцию `apply_tx`), `loyalty` (уровни), `format` (словари статусов, `platformFromUrl`), `settings`, `notify`.
- `src/app/(app)` — клиентское приложение (`requireUser`), `src/app/admin` — админка (`requireStaff`, настройки и роли — `requireAdmin`).
- Защита от двойного списания: оплата сначала атомарно переводит статус `priced → paid` (`where status='priced'`), затем вызывает `apply_tx`; при `INSUFFICIENT_FUNDS` статус откатывается.
- Кешбэк, вес и реферальный бонус начисляются один раз при `delivered` (флаг `cashback_paid`, `referral_bonus_paid`).
- Редизайн: все цвета — CSS-переменные в `:root` (`src/app/globals.css`); бренд, префикс и ссылки — через env.

## Задел на будущее

- Автопарсинг товара по ссылке — точка расширения `platformFromUrl` в `src/lib/format.ts`.
- Онлайн-оплата (сейчас пополнение вручную через менеджера), мультиязычность.

## API (JSON)

Все ответы: `{ "ok": true, ... }` или `{ "ok": false, "error": "..." }`. Авторизация: JWT в cookie `sid` (выдаётся при входе). Изменяющие запросы принимают только `Content-Type: application/json`.

| Метод и адрес | Что делает |
|---|---|
| `POST /api/auth/register`, `POST /api/auth/login` | регистрация и вход (по почте и паролю) |
| `POST /api/auth/verify`, `POST /api/auth/resend` | подтверждение почты кодом из письма и повторная отправка кода |
| `GET /api/me` | мой профиль |
| `PATCH /api/me` | сменить имя и/или пароль: `{ "name", "currentPassword", "newPassword" }` |
| `DELETE /api/me` | удалить (обезличить) аккаунт: `{ "password" }` |
| `GET /api/addresses` / `POST /api/addresses` | список адресов / добавить: `{ "recipient", "phone", "city", "address" }` |
| `GET`, `PATCH`, `DELETE /api/addresses/{id}` | один адрес / изменить (можно часть полей) / удалить |

Пример (curl):

```bash
curl -c jar.txt -H "Content-Type: application/json" -d '{"email":"me@example.com","password":"секрет123"}' https://ВАШ-САЙТ/api/auth/login
curl -b jar.txt https://ВАШ-САЙТ/api/me
curl -b jar.txt -H "Content-Type: application/json" -d '{"recipient":"Иван","phone":"+79990000000","city":"Москва","address":"ул. Ленина, 1"}' https://ВАШ-САЙТ/api/addresses
curl -b jar.txt -X PATCH -H "Content-Type: application/json" -d '{"city":"Казань"}' https://ВАШ-САЙТ/api/addresses/<id>
curl -b jar.txt -X DELETE https://ВАШ-САЙТ/api/addresses/<id>
```

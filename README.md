# FitBot

[![CI](https://github.com/markermoane/FitBot/actions/workflows/ci.yml/badge.svg)](https://github.com/markermoane/FitBot/actions/workflows/ci.yml)

**FitBot** — Telegram-бот для персонального фитнес-трекинга: дневник питания (включая оценку блюд по фото через Gemini Vision), замеры веса и талии, силовые тренировки, генерация и редактирование планов тренировок и питания с помощью ИИ, AI-коуч и веб-кабинет с графиками прогресса.

Проект написан на TypeScript, работает как набор serverless-функций Vercel и хранит данные в libSQL (локальный файл или Turso).

> Материал носит справочный характер и не заменяет консультацию врача или тренера.

## Скриншоты

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/01-profile.png" width="260" alt="Профиль"><br><sub>Профиль и норма КБЖУ</sub></td>
    <td align="center"><img src="docs/screenshots/02-menu.png" width="260" alt="Меню"><br><sub>Главное меню</sub></td>
    <td align="center"><img src="docs/screenshots/03-today.png" width="260" alt="Сегодня"><br><sub>Дневник за день</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/04-progress.png" width="260" alt="Прогресс"><br><sub>Прогресс и график веса</sub></td>
    <td align="center"><img src="docs/screenshots/05-plan-train.png" width="260" alt="План тренировок"><br><sub>План тренировок</sub></td>
    <td align="center"><img src="docs/screenshots/06-plan-food.png" width="260" alt="План питания"><br><sub>План питания</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/07-ai-coach.png" width="260" alt="AI-коуч"><br><sub>AI-коуч</sub></td>
    <td align="center"><img src="docs/screenshots/08-subscription.png" width="260" alt="Подписка"><br><sub>Подписка PRO</sub></td>
    <td align="center"><img src="docs/screenshots/09-pings.png" width="260" alt="Напоминания"><br><sub>Напоминания</sub></td>
  </tr>
</table>

Все изображения выше сгенерированы с демо-данными командой `npm run screenshots` (скрипт `scripts/gen-screenshots.ts`).

## Возможности

- **Онбординг и профиль**: пошаговая настройка (пол, возраст, рост, вес, цель, активность, часовой пояс), расчёт нормы калорий и БЖУ по формуле Mifflin–St Jeor, ручная корректировка КБЖУ.
- **Дневник питания**: запись еды текстом или фото (этикетки, тарелки), оценка порции и БЖУ через Gemini Vision; при неуверенной оценке бот предлагает варианты на выбор; редактирование и удаление записей, итоги за день.
- **Замеры и прогресс**: вес и талия, история замеров, график динамики веса, рабочие веса и тоннаж по упражнениям.
- **Тренировки**: дневник подходов (например, `жим 80 5х5`), план тренировок на 2–5 дней (сплит, акцент), генерация плана ИИ и его редактирование вопросом («замени упражнение…»).
- **Планы питания**: мастер настройки (число приёмов, заметки), генерация плана под КБЖУ, сохранение плана текстом или фото.
- **AI-коуч**: ответы на вопросы о питании и тренировках с учётом профиля, истории чата и целей; лимиты запросов и антиспам.
- **Разбор анализов**: фото/текст анализов с пояснением отклонений (справочно, без диагнозов).
- **Напоминания (пинги)**: вечернее напоминание о белке/калориях и воскресное напоминание о замере, учёт часового пояса пользователя, переключатель вкл/выкл.
- **Подписка и оплата**: пробный период (15 AI-запросов за 3 дня), подписка PRO на 30 дней (Telegram Stars — 250, ЮKassa/СБП — 390 ₽), дневной лимит AI-запросов для подписчиков, админ-выдача `/grant`.
- **Рефералы и анти-абуз**: реферальная ссылка `?start=ref_<id>` (+5 дней за приглашённого), привязка устройства по Telegram WebApp `initData` (HMAC-подпись, device hash), защита от дублей и саморефералов, rate-limit AI-запросов.
- **Веб-кабинет**: React-приложение (вход по одноразовому коду из бота): дашборд, график веса и талии, добавление замеров, AI-коуч, добавление еды, оплата СБП, демо-режим.
- **Оформление**: карточки-изображения 720×1180 для Telegram (resvg), баннеры, кастомные эмодзи, метрики производительности (`/ping`).

## Технологический стек

| Слой | Технологии |
|---|---|
| Язык | TypeScript 5.8 (strict), ESM |
| Telegram-бот | grammY, Vercel Functions |
| ИИ | Google Gemini (`@google/genai`), Vision + JSON-ответы, опциональный Google Search grounding |
| База данных | libSQL (`@libsql/client`): локальный файл или Turso |
| Валидация | zod |
| Картинки | `@resvg/resvg-js` + SVG-шаблоны |
| Веб-кабинет | React 18, Vite 5, Tailwind CSS 3 |
| Конфигурация | dotenv, переменные окружения Vercel |
| Тесты | Node.js test runner + tsx |
| Хостинг | Vercel (Functions + Cron + статика `webapp/dist`) |

## Архитектура

```
FitBot/
├─ api/                      Vercel Functions (HTTP-точки входа)
│  ├─ webhook.ts             POST /api/webhook — Telegram webhook (проверка secret)
│  ├─ app.ts                 /api/app — API веб-кабинета (auth, dashboard, metric, coach, food_add, pay_sbp)
│  ├─ verify-device.ts       POST /api/verify-device — проверка Telegram WebApp initData и привязка устройства
│  ├─ yookassa-webhook.ts    POST /api/yookassa-webhook — уведомления ЮKassa о платежах
│  └─ cron.ts                GET /api/cron — напоминания по расписанию (CRON_SECRET)
├─ src/                      Ядро приложения
│  ├─ bot.ts                 Команды, экраны, онбординг, сценарии, платежи, рефералы
│  ├─ db.ts                  Схема и запросы к libSQL (15 таблиц)
│  ├─ vision.ts              Промпты и вызовы Gemini (еда, анализы, планы, коуч)
│  ├─ cards.ts               Рендер карточек и баннеров в PNG/SVG
│  ├─ format.ts              Парсинг сообщений, таблицы, форматирование
│  ├─ nutrition.ts           Расчёт нормы калорий и БЖУ
│  ├─ cron.ts                Логика расписаний и часовых поясов
│  ├─ yookassa-api.ts        Создание платежей ЮKassa
│  ├─ ui.ts, perf.ts         Отправка экранов, метрики производительности
│  ├─ custom-emojis.ts, config.ts
│  └─ emoji-ids.json         Карта кастомных эмодзи (заполняется скриптом)
├─ webapp/                   Веб-кабинет (React + Vite + Tailwind), собирается в webapp/dist
├─ scripts/                  Служебные скрипты (webhook, команды, БД, баннеры, скриншоты)
├─ assets/fonts/             Открытые шрифты PT Sans и Russo One (SIL OFL 1.1) + тексты лицензий
├─ public/                   verify.html, баннеры
├─ docs/                     SCIENCE.md (источники), screenshots/ (демо-скриншоты)
├─ tests/                    Автотесты (node:test)
├─ vercel.json               Регион, cron, сборка webapp, rewrites
└─ .env.example              Шаблон переменных окружения (только заглушки)
```

**Таблицы БД:** `profiles`, `weigh_ins`, `food_entries`, `pending_food_requests`, `analyses`, `payments`, `chat_messages`, `workout_logs`, `checkins`, `workout_plans`, `body_metrics`, `saved_plans`, `media_cache`, `user_messages`, `device_bindings`.

Схема создаётся автоматически при первом обращении (`initDb()`), для ручной инициализации есть `npm run db:init`.

**HTTP-эндпоинты:**

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/webhook` | Telegram webhook; требуется заголовок `X-Telegram-Bot-Api-Secret-Token` |
| POST | `/api/app?action=auth` | Обмен одноразового кода из бота на токен веб-кабинета |
| GET | `/api/app?action=dashboard` | Данные дашборда (Bearer-токен) |
| POST | `/api/app?action=metric` | Добавить вес/талию |
| POST | `/api/app?action=coach` | Вопрос AI-коучу (учитывает лимиты) |
| POST | `/api/app?action=food_add` | Добавить еду текстом |
| POST | `/api/app?action=pay_sbp` | Создать платёж СБП через ЮKassa |
| POST | `/api/verify-device` | Проверка `initData` Telegram WebApp и привязка устройства |
| POST | `/api/yookassa-webhook` | Уведомления ЮKassa |
| GET | `/api/cron` | Напоминания; авторизация `Authorization: Bearer <CRON_SECRET>` |

## Быстрый старт

Требования: Node.js 20+ (рекомендуется 22 LTS), npm.

```powershell
git clone https://github.com/markermoane/FitBot.git
cd FitBot
npm install
Copy-Item .env.example .env
# Заполни в .env минимум: FIT_BOT_TOKEN, ALLOWED_USER_ID, GEMINI_API_KEY, TELEGRAM_WEBHOOK_SECRET, APP_URL
npm run db:init
npm run typecheck
npm test
```

Для локальной разработки без Telegram можно сразу использовать файловую БД `DATABASE_URL=file:./fitbot.local.db` (значение по умолчанию в `.env.example`).

### Локальный запуск API и веб-кабинета

```powershell
# API (Vercel Functions) на http://localhost:3000
npx vercel dev

# Веб-кабинет на http://localhost:5173 (проксирует /api на localhost:3000)
npm --prefix webapp install
npm run dev --prefix webapp
```

Для реального Telegram webhook локально нужен публичный HTTPS-адрес (туннель), а `APP_URL` и webhook должны указывать на него.

### Сборка веб-кабинета

```powershell
npm run build --prefix webapp
```

## Переменные окружения

| Переменная | Обязательна | Назначение |
|---|---|---|
| `FIT_BOT_TOKEN` | да | Токен Telegram-бота от @BotFather |
| `ALLOWED_USER_ID` | да | Числовой Telegram ID владельца/администратора |
| `GEMINI_API_KEY` | да | API-ключ Google Gemini (AI Studio) |
| `TELEGRAM_WEBHOOK_SECRET` | да (для webhook) | Секрет проверки запросов Telegram (≥ 32 символов) |
| `APP_URL` | да (для деплоя) | Публичный HTTPS-адрес приложения |
| `WEBAPP_URL` | нет | Адрес веб-кабинета (по умолчанию = `APP_URL`) |
| `GEMINI_MODEL` | нет | Модель Gemini (по умолчанию `gemini-3.5-flash-lite`) |
| `GEMINI_FALLBACK_MODEL` | нет | Резервная модель Gemini |
| `GEMINI_SEARCH_ENABLED` | нет | Включить Google Search grounding (по умолчанию `true`) |
| `DATABASE_URL` | нет | libSQL URL; по умолчанию `file:./fitbot.local.db` |
| `DATABASE_AUTH_TOKEN` | для Turso | Токен доступа к Turso |
| `CRON_SECRET` | для cron | Секрет вызова `/api/cron` |
| `BOT_TZ_OFFSET_MIN` | нет | Смещение часового пояса по умолчанию в минутах (240 = UTC+4) |
| `AI_RATE_LIMIT_MS` | нет | Минимальный интервал между AI-запросами пользователя (по умолчанию 4000 мс) |
| `YOOKASSA_SHOP_ID` | нет | ID магазина ЮKassa (включает оплату СБП) |
| `YOOKASSA_SECRET_KEY` | нет | Секретный ключ ЮKassa |
| `YOOKASSA_PROVIDER_TOKEN` | нет | Токен провайдера платежей Telegram |
| `EXTERNAL_PAY_URL` | нет | Ссылка на внешнюю оплату (необязательная кнопка) |

`.env.example` содержит только заглушки. Реальный `.env` в git не попадает (см. `.gitignore`).

## Настройка Telegram и деплой на Vercel

1. Создай бота в @BotFather и получи токен → `FIT_BOT_TOKEN`.
2. Получи API-ключ Gemini в Google AI Studio → `GEMINI_API_KEY`.
3. Создай базу на [Turso](https://turso.tech) → `DATABASE_URL` (`libsql://…`) и `DATABASE_AUTH_TOKEN`. Файл SQLite на Vercel не является постоянным хранилищем.
4. Импортируй репозиторий в Vercel (Framework Preset: Other). `vercel.json` уже задаёт установку зависимостей `webapp`, сборку и `outputDirectory: webapp/dist`, а также cron-задачу `/api/cron`.
5. Добавь переменные окружения в Vercel → Settings → Environment Variables (см. таблицу выше). Для cron задай `CRON_SECRET`.
6. Зарегистрируй webhook и меню команд (локально, с теми же значениями в `.env`):

```powershell
npm run webhook:set
npm run commands:set
```

### Оплата (необязательно)

- **Telegram Stars** работают без дополнительных ключей.
- **ЮKassa (СБП)**: заполни `YOOKASSA_SHOP_ID` и `YOOKASSA_SECRET_KEY`; укажи в личном кабинете ЮKassa URL уведомлений `https://<APP_URL>/api/yookassa-webhook`. Кнопка «Оплатить СБП» появится автоматически. `YOOKASSA_PROVIDER_TOKEN` нужен только для платежей через Telegram-провайдера.

## Скрипты

| Команда | Описание |
|---|---|
| `npm run typecheck` | Проверка типов TypeScript |
| `npm test` | Автотесты (`tsx --test tests/*.test.ts`) |
| `npm run db:init` | Инициализация схемы БД |
| `npm run webhook:set` | Установка Telegram webhook (`APP_URL`, `FIT_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`) |
| `npm run commands:set` | Регистрация команд и описания бота в Telegram |
| `npm run screenshots` | Генерация демо-скриншотов карточек в `docs/screenshots/` |
| `npm run dev --prefix webapp` | Dev-сервер веб-кабинета (Vite) |
| `npm run build --prefix webapp` | Сборка веб-кабинета (`tsc --noEmit && vite build`) |

Дополнительно в `scripts/` есть `gen-banners.ts` (баннеры в `public/banners/`) и `gen-custom-emojis.ts` (карта кастомных эмодзи в `src/emoji-ids.json`).

## Тесты и CI

- 24 файла тестов, 121 тест: онбординг, парсинг сообщений, расчёт КБЖУ, дневник, планы, cron-напоминания, биллинг (Stars, ЮKassa-флоу), рефералы, анти-абуз (HMAC `initData`, device hash, rate-limit), рендер карточек, e2e-сценарий команд.
- Тесты используют временные файлы БД в системной папке temp и не требуют реальных ключей.
- GitHub Actions (`.github/workflows/ci.yml`) на каждый push/PR запускает `typecheck`, `test` и сборку веб-кабинета.

## Безопасность

- Никогда не коммить `.env`, ключи, токены и личные данные. В репозитории хранится только `.env.example` с заглушками.
- Если секрет попал в репозиторий или историю — перевыпусти ключ (BotFather `/revoke`, новый ключ Gemini, новый токен Turso, новый `TELEGRAM_WEBHOOK_SECRET`, ключи ЮKassa).
- Доступ к боту ограничен администратором (`ALLOWED_USER_ID`) и проверкой устройства; запросы к `/api/cron` защищены `CRON_SECRET`, к `/api/webhook` — `TELEGRAM_WEBHOOK_SECRET`.
- Не отправляйте в сторонние ИИ медицинские документы, если не согласны на их обработку. Фото и тексты еды/анализов отправляются в Gemini для оценки.

## Ограничения

- Vercel Functions не являются постоянным процессом: бот работает по webhook, данные должны храниться в Turso (локальный файл подходит только для разработки).
- Оценка блюда по фото ориентировочная; для точности указывайте массу и состав.
- Разбор анализов и советы ИИ носят справочный характер, не являются диагнозом или назначением лечения.
- Тарифы и лимиты Telegram, Vercel, Gemini, Turso и ЮKassa могут меняться — проверяйте актуальные условия.

## Лицензия

Файл лицензии в репозитории не добавлен; лицензия не определена. Шрифты в `assets/fonts/` распространяются по SIL Open Font License 1.1 (см. `OFL-PTSans.txt`, `OFL-RussoOne.txt`).

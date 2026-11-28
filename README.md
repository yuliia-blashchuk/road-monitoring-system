# RoadMap — система моніторингу стану доріг та ремонтних робіт

Командний проєкт з дисципліни «Проєктування інформаційних систем», НУ «Львівська політехніка», гр. ОІ-31, ОІ-33.

Система об'єднує комунальні служби, дорожню поліцію та підрядників навколо єдиної карти стану доріг міста. Водії повідомляють про ями, аварії й перешкоди прямо з карти, сигнал одразу надходить відповідальній службі, а водій отримує зворотний зв'язок про результат.

## Команда

| Роль | Учасник | GitHub |
|---|---|---|
| Керівник проєкту / Scrum-майстер | | |
| Бізнес-аналітик | | |
| Архітектор системи | | |
| Data Governance Engineer | | |
| Розробник (Backend / Integration) | | |
| Розробник (Frontend / UX) | | |
| QA / Тестувальник | | |

## Стек

- **Бекенд:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0 + GeoAlchemy2, Alembic
- **База даних:** PostgreSQL 16 + PostGIS 3
- **Фронтенд:** React + TypeScript, Vite, Leaflet + OpenStreetMap (PWA)
- **Інфраструктура:** Docker Compose, GitHub Actions
- **Якість коду:** pytest, Ruff; ESLint, Prettier

## Структура репозиторію

```
road-monitoring-system/
├── backend/                 # API на FastAPI (модульний моноліт)
│   ├── app/
│   │   ├── main.py          # створення застосунку, підключення модулів
│   │   ├── core/            # налаштування, БД, безпека (JWT, RBAC), шина подій
│   │   ├── modules/         # кожен модуль: router · service · repository · models · schemas
│   │   │   ├── users/           # користувачі, ролі, вхід
│   │   │   ├── reports/         # заявки, статуси, підтвердження
│   │   │   ├── routing/         # правила й геозони
│   │   │   ├── dedup/           # пошук дублікатів, пріоритет
│   │   │   ├── work_orders/     # підрядні роботи
│   │   │   ├── notifications/   # WebSocket і email
│   │   │   ├── audit/           # журнал змін
│   │   │   └── admin/           # довідники
│   │   └── integrations/    # адаптер міських систем (мок і реальний)
│   ├── migrations/          # міграції Alembic
│   ├── tests/               # тести pytest
│   ├── Dockerfile
│   └── requirements*.txt
├── frontend/                # React-застосунок (PWA)
├── docs/                    # документація, ADR, діаграми
├── scripts/windows/         # запуск бекенду без Docker (.bat)
├── docker-compose.yml       # запуск усього однією командою
├── .env.example             # шаблон налаштувань
└── CONTRIBUTING.md          # правила гілок, комітів і code review
```

Шари всередині модуля: **router** (прийом запиту, перевірка прав) → **service** (бізнес-правила) → **repository** (запити до БД). Модулі не звертаються до таблиць одне одного напряму.

## Як запустити

Є два рівноцінні способи. Код однаковий, різниця лише в тому, чим запускати; для фронтенду бекенд в обох випадках доступний за адресою `http://localhost:8000/api/v1`.

### Спосіб A — Docker (одна програма, все автоматично)

Потрібно: [Git](https://git-scm.com/) і [Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Створи файл налаштувань із шаблону (один раз):
   - Windows (cmd): `copy .env.example .env`
   - macOS / Linux: `cp .env.example .env`
2. Запусти:
   ```
   docker compose up --build
   ```
3. Демо-акаунти: `docker compose exec api python -m app.scripts.create_demo_users`
4. Демо-дані для показу (акаунти всіх ролей, 53 заявки з історією статусів, підтвердженнями й журналом аудиту): `docker compose exec api python -m app.scripts.seed_demo_data`

Зупинити: `Ctrl + C`, потім `docker compose down`. Стерти дані БД повністю: `docker compose down -v`.

### Спосіб B — без Docker (Windows)

Потрібно:
- [Python 3.12+](https://www.python.org/downloads/) — під час встановлення постав галочку **Add python.exe to PATH**;
- [PostgreSQL](https://www.postgresql.org/download/windows/) з PostGIS — після встановлення PostgreSQL запуститься Stack Builder: вибери свій сервер → **Spatial Extensions** → **PostGIS**. Запам'ятай пароль користувача `postgres`.

Далі двічі клацни по файлах у папці `scripts\windows`:

| Файл | Що робить |
|---|---|
| `1-setup-backend.bat` | перший раз створить `.env` і відкриє його — впиши `POSTGRES_USER=postgres` і свій пароль, збережи й запусти скрипт ще раз; далі встановить бібліотеки, створить базу й таблиці |
| `2-run-backend.bat` | запускає бекенд на http://localhost:8000 |
| `3-test-backend.bat` | запускає автотести |
| `4-create-demo-users.bat` | створює демо-акаунти |
| `5-seed-demo-data.bat` | демо-акаунти + 53 заявки з історією статусів і журналом аудиту |

### Перевірка (для обох способів)

- http://localhost:8000/docs — документація API (Swagger)
- http://localhost:8000/api/v1/health/db — має показати версію PostGIS

### Для фронтенду

- Адреса API: `http://localhost:8000/api/v1` (краще винести у змінну `VITE_API_URL`, щоб потім легко змінити на адресу сервера).
- Дозволені адреси фронтенду задаються в `.env` → `CORS_ORIGINS` (за замовчуванням `http://localhost:5173`).
- Вхід: `POST /auth/login` (форма `username` = email, `password`) → `access_token`; далі в кожному запиті заголовок `Authorization: Bearer <access_token>`.
- Які кнопки показувати: `GET /auth/me/permissions`.

### Корисні команди

```
docker compose exec api pytest                                  # тести
docker compose exec api ruff check .                            # перевірка стилю
docker compose exec api alembic revision --autogenerate -m "опис"   # нова міграція
docker compose exec api alembic upgrade head                    # застосувати міграції
```

## База даних

PostgreSQL 16 + PostGIS. Схема створюється міграціями Alembic автоматично під час `docker compose up` (`alembic upgrade head`):

| Міграція | Що робить |
|---|---|
| `0001` | вмикає PostGIS |
| `0002` | таблиці за ER-моделлю (15 таблиць), обмеження CHECK/UNIQUE, геоіндекси, тригери незмінності журналів |
| `0003` | довідники: ролі, типи проблем, служби, межа міста, правила маршрутизації, політики доступу (RBAC) |

Підключитися до БД з комп'ютера (DBeaver, pgAdmin): `localhost:5432`, база/користувач/пароль — з `.env`.

## Вхід і демо-користувачі

- `POST /api/v1/auth/register` — реєстрація водія (обов'язкові згоди `terms` і `personal_data`).
- `POST /api/v1/auth/login` — вхід, повертає JWT-токен (поле `username` — це email).
- `GET /api/v1/auth/me` — поточний користувач.

Створити демо-акаунти для кожної ролі (пароль `Demo12345`):

```
docker compose exec api python -m app.scripts.create_demo_users
```

Без Docker — двічі клацнути `scripts\windows\4-create-demo-users.bat`.

| Email | Роль |
|---|---|
| driver@roadmap.local | Водій |
| dispatcher@roadmap.local | Диспетчер комунальної служби Залізничного району |
| dispatcher2@roadmap.local | Диспетчер комунальної служби Шевченківського району |
| operator@roadmap.local | Оператор комунальної служби Залізничного району |
| police@roadmap.local | Дорожня поліція |
| contractor@roadmap.local | Підрядник |
| admin@roadmap.local | Адміністратор |
| dg@roadmap.local | Data Governance |

У Swagger (`/docs`) натисни **Authorize**, введи email у поле `username` і пароль — далі всі запити йдуть з токеном.

## Права доступу (RBAC)

Права задаються таблицею `access_policy` (матриця «роль × ресурс × дія», п. 3.4 звіту) і перевіряються на сервері для кожного запиту:

```python
from typing import Annotated
from fastapi import Depends
from app.core.access_control import AccessContext, require

ChangeStatus = Annotated[AccessContext, Depends(require("report", "change_status"))]

@router.patch("/reports/{report_id}/status")
async def change_status(report_id: int, ctx: ChangeStatus, ...):
    await ctx.ensure_target(entity_id=report_id, service_ids=[report.service_id, report.copy_service_id])
```

- немає політики для ролі → **403** і запис `ACCESS_DENIED` у журнал аудиту;
- `ctx.scope` — область дії (`own`, `service`, `all`, `public`), `ensure_target()` перевіряє конкретний запис;
- `app.core.classification.filter_request()` прибирає з відповіді поля, які роль бачити не повинна.

Тести працюють з окремою базою `roadmap_test`, яка створюється автоматично.

## Створення заявки (KAN-57)

`POST /api/v1/reports` — лише для водія, формат `multipart/form-data`:

| Поле | Обов'язкове | Правило |
|---|---|---|
| `problem_type` | так | код з `GET /api/v1/problem-types` (`pothole`, `obstacle`, …) |
| `latitude`, `longitude` | так | WGS84; точка в межах міста, інакше 422 «Ділянка не обслуговується» |
| `comment` | ні | до 300 символів |
| `photos` | ні | до 3 файлів JPEG / PNG / WebP, кожен до 5 МБ; EXIF видаляється |
| `media_sharing_consent` | якщо є фото або коментар | `true` — згода передати службі фото й коментар |
| `address`, `device_created_at` | ні | адреса; час створення офлайн-заявки (не старше 24 год) |

Відповіді: **201** з `number`, `status`, `priority`, `service` і `copy_service` (визначає маршрутизація, див. нижче), **422** з назвою поля в `detail[0].loc`, **403** без згоди на обробку персональних даних, **429** після 10 заявок за годину.

Приклад для фронтенду:

```ts
const body = new FormData()
body.append('problem_type', 'pothole')
body.append('latitude', String(lat))
body.append('longitude', String(lng))
body.append('comment', comment)
body.append('media_sharing_consent', 'true')
files.forEach((file) => body.append('photos', file))

await fetch(`${API_URL}/reports`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` }, // Content-Type не задавати: браузер додасть сам
  body,
})
```

Фото зберігаються в папці `backend/media` (налаштування `MEDIA_DIR`); у продуктиві замість неї буде MinIO через той самий інтерфейс `app/core/storage.py`.

## Маршрутизація заявок (KAN-58)

Під час створення заявки служба, служба-копія й початковий пріоритет визначаються за таблицею `routing_rule`: правило підходить, якщо збігається тип проблеми і точка лежить у зоні служби (`service.zone`). Правила зберігаються в БД, тому нове правило додається без зміни коду; список видно адміністратору в `GET /api/v1/admin/routing-rules`.

| Тип | Служба | Копія | Пріоритет |
|---|---|---|---|
| Яма | комунальна служба району | — | середній |
| Пошкоджене покриття | комунальна служба району | — | низький |
| Несправний світлофор | комунальна служба району | — | високий |
| Інше | комунальна служба району | — | низький |
| Аварія (ДТП) | дорожня поліція | комунальна служба району | критичний |
| Перешкода | дорожня поліція | комунальна служба району | високий |

Місто поділено на дві демонстраційні зони: Залізничний район (захід, довгота до 24.03) і Шевченківський (схід). Якщо правила немає, заявка лишається без служби (`service = null`) і потрапляє адміністратору.

## Статуси заявки та історія змін (KAN-59)

```
Нова ──► Прийнята ──► В роботі ──► Усунена               (власні сили служби)
  │          │            └──────► Виконана ──► Усунена  (підрядник, потім служба)
  └──────────┴──► Відхилена (лише з причиною)
```

| Перехід | Хто може |
|---|---|
| Нова → Прийнята, Нова / Прийнята → Відхилена | диспетчер або поліція своєї служби |
| Прийнята → В роботі | служба або призначений підрядник |
| В роботі → Усунена | служба (якщо підрядника не призначено) |
| В роботі → Виконана | лише підрядник |
| Виконана → Усунена | лише служба після фотозвіту (БП-6) |

Правила переходів записані в одному місці — `backend/app/modules/reports/lifecycle.py`. Статус змінюють і основна служба, і служба-копія: наприклад, перешкоду фіксує поліція, а прибирає й ставить «Усунена» комунальна служба району.

**Змінити статус:** `PATCH /api/v1/reports/{id}/status`

```json
{ "status": "accepted", "comment": "Бригада виїде протягом 3 днів", "deadline": "2026-11-25" }
{ "status": "rejected", "reject_reason": "Не підтверджено на місці" }
{ "status": "accepted", "needs_contractor": true, "deadline": "2026-12-10" }
```

**Спосіб усунення (KAN-122, UC-02 крок 3).** Приймаючи заявку, служба обирає: «Власними силами» (`needs_contractor` не вказано або `false` — служба сама веде заявку до «Усунена») або «Потребує підрядника» (`needs_contractor: true` — заявка потрапляє до списку адміністратора `GET /api/v1/work-orders/pending`). Поле приймається лише під час переходу в «Прийнята», інакше **422**.

**Перенаправити іншій службі (KAN-120, UC-02 A1):** `POST /api/v1/reports/{id}/redirect` з `{ "service_id": 3, "comment": "Зона іншої служби" }`. Коментар обов'язковий, статус не змінюється; перенаправляє лише основна служба заявки зі статусом «Нова» або «Прийнята». Список служб: `GET /api/v1/services`.

Відповіді: **200** з новим статусом і `next_statuses` (які кнопки показати далі), **409** — перехід недопустимий, **403** — чужа заявка (інша служба чи інший підрядник) або чужий перехід (наприклад, підрядник ставить «Усунена»), **422** — немає причини відхилення або строк у минулому. Кожна зміна в одній транзакції пише запис у `status_history` і `STATUS_CHANGED` у журнал аудиту; кінцеві статуси заповнюють `closed_at`.

**Таймлайн:** `GET /api/v1/reports/{id}/history` — список змін від створення заявки (`to_label` — назва статусу українською). Бачать: автор-водій, основна служба і служба-копія, призначений підрядник, адміністратор. Водій не бачить, хто з працівників змінив статус.

## Читання заявок: карта, мої звернення, картка, черга

Звідси фронтенд бере дані замість демо-даних (`frontend/src/data/mapEvents.ts`). Назви полів — як у таблицях БД; координати — `lat`, `lng`.

| Ендпоінт | Хто | Що повертає |
|---|---|---|
| `GET /api/v1/reports` | усі, без входу | список для карти: `id, number, problem_type, problem_label, icon, color, status, status_label, lat, lng, address, confirmations_count, created_at` |
| `GET /api/v1/reports/my` | водій | `{ total, limit, offset, items }` — свої заявки (усі статуси) + `comment, service, photos_count, updated_at` |
| `GET /api/v1/reports/{id}` | автор, служба (зокрема копія), призначений підрядник, адмін | картка: поля карти + `service` і, залежно від ролі, `comment, priority, deadline, progress_percent, reject_reason, copy_service, author` (служба — псевдонім «Заявник #…»), `photos`, `next_statuses` |
| `GET /api/v1/reports/{id}/photos/{photo_id}` | ті, хто може бачити фото (табл. 14) | сам файл фото або акта |
| `GET /api/v1/queue` | служба, підрядник, адмін | `{ total, limit, offset, items }` — черга: спершу critical → high → medium → low, усередині старіші раніше; `is_copy` — заявка прийшла службі копією; `needs_contractor` — обрано «Потребує підрядника» |
| `GET /api/v1/work-orders/pending` | адмін | список «Очікує підрядника»: `id, number, status, priority, problem_type, address, service, deadline, created_at` — заявки з `needs_contractor`, яким ще не призначено підрядника |

**Фільтри карти:** `?bbox=мін_довгота,мін_широта,макс_довгота,макс_широта` (видима частина карти), `?type=pothole&type=accident`, `?status=accepted`. Усунені й відхилені заявки на карті не показуються (БП-4), підозрілі теж.

**Поля за роллю** (табл. 11): водій не бачить внутрішніх полів служби; підрядник не бачить автора й коментаря (БП-5); поля, яких ролі не можна, у відповіді просто відсутні. Перегляд оригіналу фото адміністратором пишеться в журнал (`PHOTO_VIEWED`).


## Сповіщення про зміну статусу (KAN-61)

Коли служба або підрядник змінює статус, модуль заявок публікує подію `StatusChanged` у внутрішню шину подій (`backend/app/core/events.py`). Модуль сповіщень підписаний на цю подію і:

1. створює запис у таблиці `notification` для автора заявки й усіх, хто її підтвердив («Теж бачу»), крім того, хто сам змінив статус;
2. надсилає лист тим, хто дав згоду `email_notifications`.

Текст: `Заявка №1024: статус змінено на «Прийнята». Служба: … Коментар: … Орієнтовний строк: 25.11.2026.` Подія публікується після збереження статусу, тому збій сповіщень чи пошти не скасовує зміну статусу.

| Ендпоінт | Що робить |
|---|---|
| `GET /api/v1/notifications` | мої сповіщення, новіші спершу: `{ total, unread, items }`; `?unread_only=true`, `limit`, `offset` |
| `POST /api/v1/notifications/{id}/read` | позначити прочитаним (чуже — 404) |
| `POST /api/v1/notifications/read-all` | позначити всі прочитаними |

Фронтенд може опитувати `GET /notifications` раз на 15–20 с (вимога QR-03: ≤ 30 с).

**Email.** Якщо `SMTP_HOST` у `.env` порожній (за замовчуванням), листи не надсилаються, а лише записуються в лог. Для демо можна запустити [Mailpit](https://mailpit.axllent.org/) і вказати `SMTP_HOST=localhost`, `SMTP_PORT=1025`: листи буде видно на `http://localhost:8025`.

## Журнал аудиту (KAN-60)

Таблиця `audit_log` фіксує дії користувачів: хто (`actor_id`, `actor_role`), що (`action`), з чим (`entity_type`, `entity_id`), старе й нове значення, IP і `correlation_id` запиту. Журнал **лише доповнюється**: тригери БД забороняють `UPDATE`, `DELETE` і `TRUNCATE` для `audit_log` і `status_history` (QR-13). Паролі й токени в журнал не потрапляють, email маскується.

| Подія | Коли пишеться |
|---|---|
| `LOGIN_SUCCESS`, `LOGIN_FAILED` | вхід |
| `CONSENT_GRANTED` | водій надав згоду |
| `REPORT_CREATED` | створено заявку (служба, пріоритет, правило маршрутизації) |
| `STATUS_CHANGED` | змінено статус заявки (старий і новий статус) |
| `ACCESS_DENIED` | відмова 403 (ендпоінт і причина) |
| `AUDIT_VIEWED` | хтось переглянув журнал (з якими фільтрами) |

Переглядати журнал можуть адміністратор і Data Governance:

- `GET /api/v1/audit` — записи від новіших до старіших: `{ total, limit, offset, items }`. Фільтри: `action`, `actor_id`, `actor_role`, `entity_type`, `entity_id`, `result`, `correlation_id`, `date_from`, `date_to`; сторінки — `limit` (до 500) і `offset`. Наприклад, уся історія заявки 5: `?entity_type=request&entity_id=5`.
- `GET /api/v1/audit/actions` — які типи подій є в журналі та скільки їх (для випадного списку фільтра).

У тестах таблиці очищуються в режимі `session_replication_role = replica`, який вимикає тригери лише в тестовій базі на час очищення.

### Сторінка журналу (KAN-67)

Адреса у фронтенді: `/audit`. Відкривається лише для ролей адміністратор і Data Governance, посилання «Журнал аудиту» є в їхніх кабінетах. Іншим ролям сторінка недоступна, а сервер однаково відповідає 403 і пише `ACCESS_DENIED`.

**Фільтри:** період (з / по), подія, результат (успіх, помилка, відмова), роль, користувач (id), сутність (заявка, згода, фото, підрядні роботи, журнал аудиту, політика доступу) та її id. Події в списку згруповано: «Заявки», «Передача даних», «Підрядні роботи», «Персональні дані», «Безпека», «Службові».

**Таблиця:** час, хто, подія з коротким підсумком українською (наприклад, «Нова → Прийнята»), сутність, результат. Рядок розгортається і показує «Було» / «Стало». Кнопка «Показати всі записи операції» відбирає записи з тим самим `correlation_id`, тобто все, що сталося в межах одного запиту (data lineage).

**Сторінки** по 50 записів. Під час пошуку запам'ятовується момент часу («знімок»), і всі сторінки беруться до нього, тому нові записи (зокрема `AUDIT_VIEWED` від самого перегляду) не зсувають список. Щоб побачити свіжі записи, натисніть «Застосувати» ще раз.

IP-адреса на сторінці не показується (мінімізація персональних даних); вона лишається лише в базі для розслідувань.

Файли: `frontend/src/pages/AuditLogPage.tsx`, `AuditLogPage.css`, `frontend/src/services/auditApi.ts`.

## Як працюємо з Git

Коротко: у `main` напряму не пишемо. Кожна задача робиться в окремій гілці, потім відкривається Pull Request, і після рев'ю він зливається в `main`. Детально описано в [CONTRIBUTING.md](CONTRIBUTING.md).
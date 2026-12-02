# Состояние проекта Proxima Web

Новый чистый веб-репозиторий поверх Oracle 26ai Free (`Next.js App Router` + `node-oracledb Thin Mode`).
Прежний архив C#/Avalonia оставлен нетронутым в `../proxima_v1` как справочник.

## Текущий статус задач (`T01–T12`)

| ID | Задача | Статус | Что сделано / что осталось |
|---|---|---|---|
| T00 | Инициализация репозитория и правил | Выполнено | Создан `proxima-web`, перенесена проверенная Oracle БД (22 таблицы, 11 PL/SQL-пакетов), зафиксированы `AGENTS.md` и бэклог `T01–T12`. |
| T01 | Каркас Next.js, слои, Oracle Thin Mode, дизайн-система и Auth | Выполнено | Собраны слои `domain` → `infrastructure` → `application` → `composition`, `OracleAuthRepository` / `OracleCatalogRepository`, подписанная `httpOnly`-сессия, угловатый UI (`0px`, VandsLab + Lugano Living Lab, dark/light, локальные шрифты `Golos Text Variable` и `JetBrains Mono Variable`), `/`, `/login`, `/register`, `/dashboard`, `/admin`. Все проверки пройдены, включая живой тест Oracle. |
| T02 | Портфели, активы, деньги, FX и сделки (FIFO) | В очереди | PL/SQL-пакеты перенесены, требуется реализация веб-слоёв и экранов. |
| T03 | CSV-импорт, дубликаты и CSV-экспорт | Ожидает | PL/SQL `pkg_csv` и `pkg_duplicates` перенесены, требуется веб-интерфейс. |
| T04 | Риск портфеля, VWAP и Дашборд | Ожидает | Требуется доработка `pkg_analytics` (риск портфеля, Шарп, MDD, VWAP) и Дашборд. |
| T05 | Налоги РБ с контролем неполноты | Ожидает | Требуются новый PL/SQL-пакет `pkg_tax` и экран налогов. |
| T06 | Финансовые цели и сценарный прогноз | Ожидает | Требуются аудит `pkg_workspace` и UI целей. |
| T07 | Oracle ML (прогноз цены и кластеризация) | Ожидает | Требуются `pkg_ml` на `DBMS_DATA_MINING` и экраны ML. |
| T08 | Администрирование, источники, архив и настройки | Ожидает | Требуются внешние адаптеры (НБРБ/Alpaca/Binance) и веб-разделы. |
| T09 | Воспроизводимый PDF-отчёт | Ожидает | Требуются процедура снимка в Oracle и генерация PDF. |
| T10 | Нагрузочное тестирование (>= 100 000 строк) | Ожидает | Требуются генератор объёма, `DBMS_XPLAN` и оптимизация. |
| T11 | Docker-деплой и финальный аудит UI | Ожидает | Требуются production Compose + Caddy и аудит всех экранов. |
| T12 | Пояснительная записка (`.docx`) | Ожидает | Финальная записка со скриншотами, замерами и листингами. |

## Проверенные команды (`T01`)

- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 3 тестовых файла, 8/8 проверок (`auth-service.test.ts`, `session-cookie.test.ts`, `oracle-errors.test.ts`).
- `pnpm build` (`next build`) — успешно (полностью офлайн): production standalone-сборка и 6 маршрутов (`/`, `/login`, `/register`, `/dashboard`, `/admin`, `/_not-found`).
- `pnpm test:oracle` (`tsx src/__tests__/oracle-smoke.integration.ts`) — успешно: `PASS oracle-smoke: db=FREEPDB1, user=PROXIMA_APP, currencies=3, instruments=5`, прямой `SELECT` к `proxima_owner.users` отклонён.
- Живой hot-reload сервер (`pnpm dev`, Turbopack): `/` (HTTP `200`, `ORACLE ONLINE · FREEPDB1`), `/login` (HTTP `200`), `/register` (HTTP `200`).

# Состояние проекта Proxima Web

Новый чистый веб-репозиторий поверх Oracle 26ai Free (`Next.js App Router` + `node-oracledb Thin Mode`).
Прежний архив C#/Avalonia оставлен нетронутым в `../proxima_v1` как справочник.

## Текущий статус задач (`T01–T12`)

| ID | Задача | Статус | Что сделано / что осталось |
|---|---|---|---|
| T00 | Инициализация репозитория и правил | Выполнено | Создан `proxima-web`, перенесена проверенная Oracle БД (22 таблицы, 11 PL/SQL-пакетов), зафиксированы `AGENTS.md` и бэклог `T01–T12`. |
| T01 | Каркас Next.js, слои, Oracle Thin Mode, дизайн-система и Auth | Выполнено | Собраны слои `domain` → `infrastructure` → `application` → `composition`, `OracleAuthRepository` / `OracleCatalogRepository`, подписанная `httpOnly`-сессия, угловатый UI (`0px`, VandsLab + Lugano Living Lab, dark/light, интерактивное поле точек на `/`), `/`, `/login`, `/register`, `/dashboard`, `/admin`. |
| T02 | Портфели, активы, деньги, FX и сделки (FIFO) | Выполнено | Реализованы интерфейсы и Oracle-реализации (`IPortfolioRepository`, `ICashRepository`, `ITradeRepository`), маппинг ошибок шагов истории `ORA-20108`/`20109`, переключатель портфеля, `/portfolios`, `/cash` (пополнение/вывод, FX, оценка `snapshot_as_of` с `issues`), `/trades` (FIFO, правка/удаление истории) и обновлённый `/dashboard`. Живой тест `pnpm test:oracle:t02` пройден. |
| T03 | CSV-импорт, дубликаты и CSV-экспорт | Выполнено | Реализованы интерфейсы `ICsvRepository` / `IDuplicatesRepository`, Oracle-репозитории поверх `pkg_csv` и `pkg_duplicates`, Route Handler `/api/csv/export` (UTF-8 без BOM), страница `/csv` с тремя вкладками (импорт с сохранением BOM при загрузке, построчная правка RFC-4180 и симуляция истории; ручной разбор пересекающихся групп дубликатов с предпросмотром под `SAVEPOINT`; экспорт за период со счётчиком пропущенных FX-ног). Живой тест `pnpm test:oracle:t03` пройден. |
| T04 | Риск портфеля, VWAP, каталог API и Дашборд | В работе | Подэтап **T04a выполнен**: `pkg_market` расширен динамическим каталогом (`Stock`/`ETF`/`Cryptocurrency`), подключены внешние адаптеры Alpaca/Binance/НБРБ, страница `/instruments`, умный `InstrumentPicker` в `/trades` и админ-синхронизация в `/admin`. Следующий шаг **T04b**: доработка `pkg_analytics` (риск портфеля, Шарп, MDD, рыночный VWAP) и интерактивный Дашборд. |
| T05 | Налоги РБ с контролем неполноты | Ожидает | Требуются новый PL/SQL-пакет `pkg_tax` и экран налогов. |
| T06 | Финансовые цели и сценарный прогноз | Ожидает | Требуются аудит `pkg_workspace` и UI целей. |
| T07 | Oracle ML (прогноз цены и кластеризация) | Ожидает | Требуются `pkg_ml` на `DBMS_DATA_MINING` и экраны ML. |
| T08 | Администрирование, источники, архив и настройки | Ожидает | Требуются внешние адаптеры (НБРБ/Alpaca/Binance) и веб-разделы. |
| T09 | Воспроизводимый PDF-отчёт | Ожидает | Требуются процедура снимка в Oracle и генерация PDF. |
| T10 | Нагрузочное тестирование (>= 100 000 строк) | Ожидает | Требуются генератор объёма, `DBMS_XPLAN` и оптимизация. |
| T11 | Docker-деплой и финальный аудит UI | Ожидает | Требуются production Compose + Caddy и аудит всех экранов. |
| T12 | Пояснительная записка (`.docx`) | Ожидает | Финальная записка со скриншотами, замерами и листингами. |

## Проверенные команды (`T03`)

- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 8 тестовых файлов, 24/24 проверок (`auth-service`, `portfolio-service`, `cash-service`, `trade-service`, `csv-service`, `duplicates-service`, `session-cookie`, `oracle-errors`).
- `pnpm test:oracle:t03` — успешно: `PASS oracle-t03`, подтверждены импорт с BOM и переносом внутри кавычек, конфликт `-20601` и возобновление черновика, правка строки, `validate_batch` + `commit_batch`, `listGroups` + `keep_all_distinct` + `keep_one` в `pkg_duplicates`, а также экспорт за период и пустой период без BOM со счётчиком пропущенных FX-ног.
- Живой hot-reload сервер (`pnpm dev`, Turbopack): `/csv` → `307`, `/api/csv/export` → `401`.

## Проверенные команды (`T04a`)

- Oracle SQL деплой (`28_market.sql` + `26_api_grants.sql`) и прогон `114_market_catalog_api_tests.sql` + `103_analytics_tests.sql` в `proxima_v1-oracle-1` — успешно (`PASS`, 0 ошибок компиляции).
- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 10 тестовых файлов, 31/31 проверок (включая `market-providers` и `market-service`).
- `pnpm test:oracle:t04a` — успешно: `PASS oracle-t04a: total=5, categories=3`.
- Живой hot-reload сервер (`pnpm dev`): `/instruments` → `307`.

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
| T04 | Риск портфеля, VWAP, каталог API и Дашборд | Выполнено | **T04a + T04b выполнены**: динамический каталог API (`Stock`/`ETF`/`Cryptocurrency`, Alpaca/Binance/НБРБ), `/instruments`, карточка `/instruments/[instrumentId]` с OHLCV-графиком и `instrument_vwap`/`instrument_risk`; расширен Oracle `pkg_analytics` (волатильность, Шарп с сохранённой Rf, MDD, смешанный календарь `252`/`365`, рыночный VWAP); обновлён `/dashboard` с интерактивными графиками, настройкой безрисковой ставки и честным блоком `issues`. |
| T05 | Налоги РБ с контролем неполноты | Выполнено | Новый PL/SQL-пакет `pkg_tax` (`31_tax.sql`, SQL-тесты `115_tax_tests.sql`), интерфейс `ITaxRepository` / `OracleTaxRepository`, `TaxService`, страница `/taxes` с выбором года/профиля/крипто-режима (ПВТ vs 13%), компактным статусом «Расчёт неполный (N)», раскрываемым списком «Что исправить» и кнопкой дозагрузки курсов НБРБ. Живой тест `pnpm test:oracle:t05` пройден. |
| T06 | Финансовые цели и сценарный прогноз | Выполнено | В `pkg_workspace` (`27_workspace.sql`) добавлена процедура траектории `project_goal_trajectory`, пройдены SQL-тесты `101_workspace_tests.sql` и `116_goals_trajectory_tests.sql`; реализованы `IGoalRepository` / `OracleGoalRepository`, `GoalService`, страница `/goals` с формой целей (без скрытой доходности 8%), KPI, явным блоком допущений и угловатым SVG-графиком `GoalTrajectoryChart`. Живой тест `pnpm test:oracle:t06` пройден. |
| T07 | Oracle ML (прогноз цены и кластеризация) | Выполнено | Новый PL/SQL-пакет `pkg_ml` (`32_ml.sql`, SQL-тесты `117_ml_tests.sql`) на `DBMS_DATA_MINING.CREATE_MODEL2` (GLM Ridge для ML-1 на 5 торговых/календарных дней с временным holdout MAE/RMSE/MAPE и K-Means для ML-3 по доходности/волатильности/MDD), интерфейс `IMlRepository` / `OracleMlRepository`, `MlService`, панель обучения/журнала в `/admin#ml` и read-only экран `/ml` с SVG-графиками прогноза и кластеров. Живой тест `pnpm test:oracle:t07` пройден (`AAPL` + `TSLA`). |
| T08 | Администрирование, источники, архив и настройки | Выполнено | Реализованы интерфейсы и Oracle-реализации `IAdminRepository` (`pkg_admin`) и `IWorkspaceRepository` (`pkg_workspace`), точный маппинг кодов `20500..20504` / `20603`; полноценная панель `/admin` (статистика системы `UC22`, пользователи и роли `UC19–UC20`, блокировка с мгновенным отзывом сессий `UC21`, архив портфелей с восстановлением/удалением, фильтруемый журнал аудита `UC23`); страница `/settings` (профиль, источники, безрисковая ставка, теги активов и уведомления). Живой тест `pnpm test:oracle:t08` пройден. |
| T09 | Воспроизводимый PDF-отчёт | В работе | Следующий этап: серверная процедура снимка отчёта в Oracle, генерация угловатого PDF, `/reports` и тест сверки чисел PDF с ответом Oracle. |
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

## Проверенные команды (`T04b`)

- Oracle SQL деплой (`29_analytics.sql` + `26_api_grants.sql`) и прогон `113_risk_vwap_tests.sql`, `112_period_analytics_tests.sql`, `103_analytics_tests.sql` в `proxima_v1-oracle-1` — успешно (все `PASS`, 0 ошибок компиляции).
- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 12 тестовых файлов, 35/35 проверок (включая `analytics-service` и `settings-service`).
- `pnpm test:oracle:t04b` — успешно: `PASS oracle-t04b: series=5, recent_vwap_status=COMPLETE`.
- Живой hot-reload сервер (`pnpm dev`): `/dashboard` → `307`, `/instruments/00000000000000000000000000000001` → `307`.

## Проверенные команды (`T05`)

- Oracle SQL деплой (`31_tax.sql` + `26_api_grants.sql`) и прогон `115_tax_tests.sql` в `proxima_v1-oracle-1` — успешно (все 6 проверок `PASS`, 0 ошибок компиляции).
- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 13 тестовых файлов, 38/38 проверок (включая `tax-service` и `oracle-errors`).
- `pnpm test:oracle:t05` — успешно: `PASS oracle-t05: status2026=COMPLETE, issues=0, due=77.54 BYN`.
- Живой hot-reload сервер (`pnpm dev`): `/taxes` → `307`.

## Проверенные команды (`T06`)

- Oracle SQL деплой (`27_workspace.sql`) и прогон `101_workspace_tests.sql` + `116_goals_trajectory_tests.sql` в `proxima_v1-oracle-1` — успешно (`PASS`, 0 ошибок компиляции).
- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 14 тестовых файлов, 41/41 проверок (включая `goal-service.test.ts`).
- `pnpm test:oracle:t06` — успешно: `PASS oracle-t06: projected24m=3935.46 USD, points=25`.
- Живой hot-reload сервер (`pnpm dev`): `/goals` → `307`.

## Проверенные команды (`T07`)

- Oracle SQL деплой (`32_ml.sql`, `26_api_grants.sql`, `CREATE MINING MODEL` и `DBMS_DATA_MINING`) и прогон `117_ml_tests.sql` в `proxima_v1-oracle-1` — успешно (`ALL 117_ml_tests PASSED`, 0 ошибок компиляции).
- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 15 тестовых файлов, 44/44 проверок (включая `ml-service.test.ts`).
- `pnpm test:oracle:t07` — успешно: `PASS oracle-t07: ml1_run=61ADA94BB44F37A9E063030013AC2FA5, aapl_rmse=4.3047, cluster_ready=2`.
- Живой hot-reload сервер (`pnpm dev`): `/ml` → `307`, `/admin` → `307`.

## Проверенные команды (`T08`)

- `pnpm typecheck` (`tsc --noEmit`) — успешно, 0 ошибок.
- `pnpm lint` (`next lint`) — успешно, 0 предупреждений и ошибок.
- `pnpm test` (`vitest run`) — успешно: 16 тестовых файлов, 47/47 проверок (включая `admin-workspace-service.test.ts`).
- `pnpm test:oracle:t08` — успешно: `PASS oracle-t08: users=15, archived_cycle=ok, blocked_revoked=ok, audit_preserved=ok`.
- Живой hot-reload сервер (`pnpm dev`): `/admin` → `307`, `/settings` → `307`.

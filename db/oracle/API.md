# Прикладные пакеты Oracle

`24_portfolios.sql` и `25_admin.sql` устанавливаются после PKG_AUTH и PKG_LEDGER. Спецификации в SQL — точные контракты: первый параметр везде `p_token VARCHAR2`, курсоры OUT SYS_REFCURSOR, идентификаторы входа RAW(16), моменты операций TIMESTAMP WITH TIME ZONE. Идентификаторы в курсорах возвращаются RAWTOHEX-строками. Ни один пакет не выдаёт EXECUTE автоматически.

Каждый публичный вызов сначала выполняет begin_request; actor извлекается из защищённой сессии, не передаётся клиентом. Финансовый доступ разрешён только PrivateInvestor/FinancialConsultant и только к своим неархивным портфелям. Admin использует отдельный пакет. Передавать client_label может только FinancialConsultant; это метка собственного портфеля консультанта, а не право читать чужие портфели.

## PKG_PORTFOLIOS

- `list_portfolios(token,result)` → portfolio_id,name,description,client_label,base_currency,is_archived,created_at,updated_at; возвращает собственные активные портфели.
- `create_portfolio(token,name,base_currency,description,client_label,id OUT)`; `update_portfolio(token,id,name,description,client_label)`; `archive_portfolio(token,id)`. Имя обязательно, смена базовой валюты существующего портфеля не поддерживается. До/после изменения метаданных сохраняются в аудит, включая client_label. Архивирование не удаляет историю.
- `list_assets(token,portfolio,result)` → asset_id,instrument_id,ticker,name,currency,quantity,average_buy_price,current_price,is_archived.
- `list_transactions(token,portfolio,result)` → transaction_id,asset_id,type,trade_date,quantity,price,gross_amount,currency,fee_amount,tax_amount,broker,external_id,operation_order.
- `post_cash(token,portfolio,type,time,amount,currency,fee,id OUT,operation_order DEFAULT 0)`; `post_trade(token,portfolio,instrument,type,time,quantity,price,fee,id OUT,operation_order DEFAULT 0)`.
- `update_transaction(token,transaction,time,quantity,price,gross,fee,operation_order DEFAULT NULL)`; `remove_transaction(token,transaction)`.
- `get_balances(token,portfolio,result)` и `get_realized_pnl(token,portfolio,result)` сохраняют контракт PKG_LEDGER из LEDGER.md.

Поддерживаются только Deposit, Withdrawal, Buy, Sell. Проверки истории, денежных остатков, количества, FIFO и аудит финансовых изменений остаются в PKG_LEDGER. Приложение не получает прямой EXECUTE на него. Владелец пакетов должен разрешать ledger-вызовы по защищённому current_user_id; совпадение клиентского actor ID не считается аутентификацией. Простые списки не берут блокировки FOR UPDATE; ledger-чтения сохраняют существующую блокировку портфеля.

## PKG_ADMIN

Каждый вызов требует актуальную роль Admin:

- `list_users(token,result)` → user_id,login,display_name,role,account_status,failed_unlock_attempts,created_at,updated_at; без password_hash.
- `set_role(token,user,role)` принимает только Admin/PrivateInvestor/FinancialConsultant. Изменение роли отзывает все сессии пользователя.
- `set_status(token,user,status)` принимает Active/Blocked. Блокировка отзывает все сессии; активация сбрасывает счётчик ошибок входа.
- `list_audit(token,offset,limit,result)` → audit_id,user_id,action,timestamp,metadata_json. Offset — целое >=0; limit — целое 1–100. Порядок timestamp DESC,id DESC.
- `list_filtered_audit(token,actor_id,action,offset,limit,result)` → audit_id,user_id,login,action,timestamp,metadata_json. Необязательные фильтры ограничивают автора по ID и действие по подстроке без учёта регистра. Порядок и границы страницы совпадают с `list_audit`.
- `list_archived_portfolios(token,result)` → portfolio_id,owner_user_id,login,name,description,client_label,base_currency,updated_at.
- `restore_portfolio(token,id)`; `delete_archived_portfolio(token,id)` разрешены только для архивного портфеля. Окончательное удаление требует отдельного явного подтверждения в будущем UI; вызов процедуры является подтверждённой командой.
- `get_statistics(token,result)` → user_count,active_user_count,active_portfolio_count,archived_portfolio_count,transaction_count,audit_count; это счётчики объектов, не финансовая аналитика.

Изменения роли/статуса сериализуются блокировкой строк Admin по id, затем повторно проверяют право вызывающего и целевого пользователя. Запрещено лишать последнего активного администратора роли или активности. Для корректности административные записи должны проходить через этот пакет; прямой SYS-DML способен обойти инвариант. Автоматическая блокировка после ошибочных входов — самостоятельная политика PKG_AUTH и может закрыть последнего администратора, поэтому восстановление доступа через доверенного оператора БД остаётся необходимым.

Удаление архивного портфеля удаляет его transactions, import_rows/import_batches, goals, portfolio_snapshots, asset_tags/assets и сам портфель. Пользователь, инструменты, теги и audit_log сохраняются. Аудит хранит ссылку на удалённый портфель в JSON и его метаданные; финансовые события, записанные через ledger, сохраняют до/после в собственных журнальных записях.

Все изменения используют savepoint и откатывают собственные данные при любой ошибке, включая ошибку аудита. COMMIT отсутствует: клиент явно завершает бизнес-транзакцию. Пока блокировка/изменение роли не зафиксированы, другие транзакции видят ранее зафиксированное состояние согласно Oracle ACID; после COMMIT старые токены отвергаются. Автономные вход/выход из PKG_AUTH нельзя вызывать, пока эта же клиентская транзакция удерживает незавершённые изменения соответствующего пользователя/сессии.

Коды прикладных ошибок: -20400 роль портфеля, -20401 недоступный портфель, -20402 метка без права консультанта, -20403 пустое имя; -20500 роль, -20501 последний администратор, -20502 статус, -20503 параметры страницы, -20504 требуется архив. Ошибки PKG_AUTH/PKG_LEDGER передаются без подмены.

Порядок финансовой истории — trade_date,operation_order,id. operation_order — явно заданное целое 0..999999999999999999; повтор пары (момент,порядок) внутри портфеля даёт -20103. У post_cash/post_trade последний необязательный параметр после OUT id равен 0; update_transaction при NULL сохраняет прежнее значение. list_transactions возвращает operation_order последним столбцом и сортирует по этой последовательности.


## Приёмка администрирования S04

Обновите пакеты на хосте по [команде для принятых миграций](WORKSPACE.md#уведомления-в-avalonia). Из корня проекта выполните:

```sh
python3 src/database/oracle/scripts/test_secure_api.py
python3 src/database/oracle/scripts/test_auth_adapter.py
```

Первый запуск должен вывести `PASS admin_audit_actor_action_before_after_and_pagination` и `PASS role_revocation_block_logout_and_expiry_reject_existing_tokens`. Второй включает проверку, что отказ Oracle по текущему токену очищает контекст Avalonia и формирует сообщение для входа.

После готовности AppShell в S02 откройте приложение под администратором и под инвестором в двух независимых процессах. В разделе «Администрирование» назначьте инвестора консультантом. После следующего Oracle-действия во втором процессе проверьте возврат к входу и обновлённую роль после повторного входа. Затем заблокируйте аккаунт при активном сеансе, проверьте возврат к входу и отказ при повторной попытке авторизации. Разблокируйте аккаунт и подтвердите, что вход доступен. В журнале примените фильтры по автору и действию и проверьте время, изменения до и после, а также загрузку следующей страницы при наличии записей. Обычный инвестор не должен видеть раздел администратора.


## Приёмка денежных операций S05

Раздел «Деньги» вызывает `PKG_PORTFOLIOS.POST_CASH_ENTRY` и `GET_CASH_ACTIVITY` с токеном текущей Oracle-сессии. Остатки считаются из операций по каждой валюте. Начальный остаток отражается первым пополнением с выбранной датой, временем, суммой и валютой. Сервер сохраняет порядок операций с одинаковым временем под блокировкой портфеля. Проведение и аудит фиксируются одной транзакцией.

После обновления пакетов на хосте по [команде для принятых миграций](WORKSPACE.md#уведомления-в-avalonia) выполните:

```sh
python3 src/database/oracle/scripts/test_secure_api.py
python3 src/database/oracle/scripts/test_concurrency.py
```

Ожидаются `PASS owner_scoped_lists_trades_and_atomic_business_rollback` и `PASS concurrent_cash_withdrawals`. При конкурентной проверке из EUR 100 два сеанса одновременно пытаются вывести по EUR 70. Фиксируется один вывод, остаётся EUR 30. Проверка сверяет историю и аудит, затем удаляет только собственные фикстуры.

После готовности AppShell в S02 откройте «Деньги» у тестового инвестора, внесите EUR 100, выведите EUR 30 и попытайтесь вывести EUR 71. В истории должны остаться две операции, остаток EUR 70 сохраняется. Создайте пополнение в другой валюте и проверьте независимый остаток. Под администратором отфильтруйте журнал по `CashPosted` и проверьте исходную валюту, сумму и время.


## Приёмка сделок S06

Раздел «Сделки» в AppShell использует `POST_TRADE_ENTRY` и `GET_TRADE_ACTIVITY`. Oracle сохраняет сделку и комиссию одной транзакцией, вычисляет позиции и FIFO. Начальные вложения задаются покупками. Если количество существующей позиции не объясняется историей операций, приложение показывает позицию без расчётной себестоимости и блокирует новые проводки до восстановления истории.

После обновления [пакетов Oracle](WORKSPACE.md#уведомления-в-avalonia) на хосте запустите:

```sh
python3 src/database/oracle/scripts/test_secure_api.py
python3 src/database/oracle/scripts/test_concurrency.py
```

Для S06 конкурентный сценарий должен вывести `PASS concurrent_fifo_sales`. Из стартового USD 10 000 покупаются два лота AAPL: 4,25 по USD 100 с комиссией USD 4,25 и 5,75 по USD 120 с комиссией USD 5,75. Две конкурентные продажи пытаются продать по 7 единиц за USD 150 с комиссией USD 7. Фиксируется одна продажа. Чистая выручка USD 1 043, себестоимость USD 762, прибыль USD 281, остаток 3 единицы со средней себестоимостью USD 121, остаток денег USD 9 918. Проверка также подтверждает, что исходная позиция без лотов не получает расчётной себестоимости.

После подключения AppShell в S02 повторите покупки и одну продажу в Avalonia. Проверьте отдельные поля цены, количества и комиссии, остаток позиции, результат в разделе FIFO и отклонение второй продажи. Для начальной позиции без лотов проверьте сообщение о неполной истории и недоступность команд проведения.

## Приёмка исправлений истории S07

В разделе «Сделки» история денежных операций и сделок загружается через
`LIST_TRANSACTIONS`. Исправление и подтверждённое удаление вызывают
`CORRECT_HISTORY_ENTRY` и `DELETE_HISTORY_ENTRY` с токеном и выбранным портфелем.
Oracle блокирует портфель до завершения записи, проверяет принадлежность операции,
пересчитывает историю и пишет аудит. При отрицательном остатке сообщение содержит
время и порядок операции, на которой обнаружен дефицит. Изменяемые поля сохраняют
тип, инструмент и валюту исходной операции.

На хосте из корня проекта выполните в существующей PDB:

```sh
docker compose --env-file .env.oracle -f docker-compose.oracle.yml exec -T oracle sqlplus -s "/ as sysdba" <<'SQL'
WHENEVER OSERROR EXIT FAILURE
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
ALTER SESSION SET CONTAINER=FREEPDB1;
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;
@/opt/proxima/sql/40_ledger.sql
@/opt/proxima/sql/24_portfolios.sql
DECLARE
  error_count PLS_INTEGER;
BEGIN
  SELECT COUNT(*) INTO error_count FROM all_errors
    WHERE owner='PROXIMA_OWNER' AND name IN ('PKG_LEDGER','PKG_PORTFOLIOS') AND attribute='ERROR';
  IF error_count<>0 THEN
    RAISE_APPLICATION_ERROR(-20992,'History package compilation failed');
  END IF;
END;
/
@/opt/proxima/sql/104_order_tests.sql
EXIT SUCCESS
SQL
python3 src/database/oracle/scripts/test_concurrency.py
```

Зафиксируйте `PASS history_corrections_replay_cash_and_fifo_and_audit_atomically`
и `PASS concurrent_history_corrections`. После подключения AppShell в S02
войдите инвестором, выберите портфель, внесите средства, купите 10 единиц и продайте
8. В истории измените исходную покупку на 9, затем попытайтесь изменить на 5.
Проверьте пересчитанную позицию, сообщение с датой и порядком продажи,
сохранение введённых полей при отказе и запрос явного подтверждения перед удалением.

## Приёмка обмена и исторической оценки S08

- `POST_EXCHANGE` сохраняет фактическое списание и зачисление с точностью до 10
  знаков. Комиссия прибавляется к списанию в исходной валюте. Oracle назначает
  двум ногам соседний порядок и один ключ `FX:<RAWTOHEX(id списания)>` в
  `external_id`. Ключ применяется к типам `FxDebit` и `FxCredit` внутри одного
  портфеля. Запись, проверка всей последующей истории и аудит выполняются
  атомарно. `GET_EXCHANGE_HISTORY` возвращает одну строку на обмен.
- В «Администрирование → Курсы НБРБ» администратор загружает курс выбранной
  валюты к BYN. Адаптер нормализует номинал и сохраняет дату, которую вернул
  НБРБ. Для расчёта через BYN загрузите курсы обеих валют. Интерфейс допускает
  повторную загрузку той же валюты и даты.
- В «Деньги → Историческая оценка портфеля» оценка использует
  `PKG_ANALYTICS.SNAPSHOT_AS_OF`: для прошлой даты берутся данные на конец дня
  UTC, для текущей — на момент запроса. При отсутствии цены или курса
  интерфейс перечисляет пробелы. При наличии данных отображаются даты и
  источники применённых курсов. Обмены участвуют в остатках по валютам,
  при этом внешние потоки включают только пополнения и выводы.

На хосте из корня проекта обновите пакеты в существующей PDB и запустите
регрессионные и интеграционные проверки:

```sh
./src/database/oracle/scripts/oracle.sh auth
docker compose --env-file .env.oracle -f docker-compose.oracle.yml exec -T oracle sqlplus -s "/ as sysdba" <<'SQL'
WHENEVER OSERROR EXIT FAILURE
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
ALTER SESSION SET CONTAINER=FREEPDB1;
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;
@/opt/proxima/sql/103_analytics_tests.sql
@/opt/proxima/sql/104_order_tests.sql
@/opt/proxima/sql/106_fx_tests.sql
EXIT SUCCESS
SQL
```

S08 выводит `PASS exchange_posts_linked_amounts_and_source_commission`,
`PASS exchange_rejection_is_atomic_and_preserves_audit`,
`PASS valuation_rejects_future_rate_and_reports_missing` и
`PASS weekend_valuation_uses_inverse_rate_and_keeps_cash_unchanged`.
После подключения AppShell проверьте загрузку реального курса как администратор,
затем как инвестор проведите обмен с комиссией и оцените портфель за
выходной. Сверьте оба остатка, фактические суммы в истории и дату
курса в оценке. Для портфеля с отсутствующим курсом проверьте сообщение
о недостатке данных.

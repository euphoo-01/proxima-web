WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
DECLARE
  user_id_value RAW(16):=SYS_GUID();
  other_user_id RAW(16):=SYS_GUID();
  instrument_id_value RAW(16):=SYS_GUID();
  token_value VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  other_token VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  p1 RAW(16); p2 RAW(16);
  tx_id RAW(16); batch_rt RAW(16); batch_same RAW(16);
  ticker_value VARCHAR2(40):='EXP_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,12);
  c_header CONSTANT VARCHAR2(200):='trade_date,ticker,name,type,quantity,price,currency,fee,amount,operation_order';
  exported CLOB; empty_csv CLOB; period_csv CLOB;
  row_count NUMBER; fx_skipped NUMBER;
  n NUMBER; cash_val NUMBER; avg_val NUMBER;
  PROCEDURE free_lob(p_lob IN OUT CLOB) IS
  BEGIN
    IF p_lob IS NOT NULL AND DBMS_LOB.ISTEMPORARY(p_lob)=1 THEN
      DBMS_LOB.FREETEMPORARY(p_lob);
    END IF;
    p_lob:=NULL;
  END;
  PROCEDURE assert_true(p_value BOOLEAN,p_name VARCHAR2) IS
  BEGIN
    IF p_value IS NULL OR NOT p_value THEN RAISE_APPLICATION_ERROR(-20690,p_name); END IF;
    DBMS_OUTPUT.PUT_LINE('PASS '||p_name);
  END;
BEGIN
  SAVEPOINT csv_export_fixture;
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(user_id_value,'exp_'||LOWER(RAWTOHEX(user_id_value)),'Export fixture','PrivateInvestor','fixture-not-a-password-hash','Active');
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(other_user_id,'exp_other_'||LOWER(RAWTOHEX(other_user_id)),'Other investor','PrivateInvestor','fixture-not-a-password-hash','Active');
  INSERT INTO auth_sessions(id,user_id,token_hash,created_at,expires_at)
    VALUES(SYS_GUID(),user_id_value,DBMS_CRYPTO.HASH(HEXTORAW(token_value),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP,SYSTIMESTAMP+INTERVAL '1' HOUR);
  INSERT INTO auth_sessions(id,user_id,token_hash,created_at,expires_at)
    VALUES(SYS_GUID(),other_user_id,DBMS_CRYPTO.HASH(HEXTORAW(other_token),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP,SYSTIMESTAMP+INTERVAL '1' HOUR);
  INSERT INTO instruments(id,ticker,name,type,currency)
    VALUES(instrument_id_value,ticker_value,'North "Star",'||CHR(10)||'Corp','Stock','USD');

  pkg_portfolios.create_portfolio(token_value,'Export Source','USD',NULL,NULL,p1);
  pkg_portfolios.create_portfolio(token_value,'Export Roundtrip','USD',NULL,NULL,p2);

  pkg_portfolios.post_cash(token_value,p1,'Deposit',TIMESTAMP '2024-01-01 00:00:00 +00:00',5000,'USD',0,tx_id,0);
  pkg_portfolios.post_trade(token_value,p1,instrument_id_value,'Buy',TIMESTAMP '2024-01-10 10:00:00 +00:00',2.5,100.25,1.5,tx_id,0);
  pkg_portfolios.post_trade(token_value,p1,instrument_id_value,'Buy',TIMESTAMP '2024-01-10 10:00:00 +00:00',1.5,120.75,0.5,tx_id,1);
  pkg_portfolios.post_exchange(token_value,p1,TIMESTAMP '2024-01-15 12:00:00 +00:00','USD','EUR',100,90,2);
  pkg_portfolios.post_trade(token_value,p1,instrument_id_value,'Sell',TIMESTAMP '2024-02-01 09:00:00 +00:00',1,130,1,tx_id,0);

  -- 1. Экспорт подпериода фильтрует границы, сохраняет экранирование, точность и порядок
  pkg_csv.export_transactions(
    token_value,p1,
    TIMESTAMP '2024-01-10 00:00:00 +00:00',
    TIMESTAMP '2024-01-20 23:59:59 +00:00',
    row_count,fx_skipped,period_csv);
  assert_true(row_count=2
    AND DBMS_LOB.INSTR(period_csv,'"North ""Star"",'||CHR(10)||'Corp"')>0
    AND DBMS_LOB.INSTR(period_csv,'"2.5"')>0
    AND DBMS_LOB.INSTR(period_csv,'"100.25"')>0
    AND DBMS_LOB.INSTR(period_csv,'"2024-02-01')=0
    AND DBMS_LOB.INSTR(period_csv,'<')=0,
    'period_export_filters_bounds_and_preserves_precision_and_escaping');
  assert_true(fx_skipped=2,'fx_legs_counted_as_skipped_without_breaking_roundtrip');
  free_lob(period_csv);

  -- 2. Пустой период возвращает только заголовок CSV
  pkg_csv.export_transactions(
    token_value,p1,
    TIMESTAMP '2023-01-01 00:00:00 +00:00',
    TIMESTAMP '2023-12-31 23:59:59 +00:00',
    row_count,fx_skipped,empty_csv);
  assert_true(row_count=0 AND fx_skipped=0 AND empty_csv=TO_CLOB(c_header||CHR(13)||CHR(10)),
    'empty_period_returns_header_only_csv');
  free_lob(empty_csv);

  -- 3. Некорректный диапазон дат отклоняется
  BEGIN
    pkg_csv.export_transactions(
      token_value,p1,
      TIMESTAMP '2024-02-01 00:00:00 +00:00',
      TIMESTAMP '2024-01-01 00:00:00 +00:00',
      row_count,fx_skipped,period_csv);
    RAISE_APPLICATION_ERROR(-20691,'invalid_period_accepted');
  EXCEPTION WHEN OTHERS THEN
    free_lob(period_csv);
    IF SQLCODE<>-20600 THEN RAISE; END IF;
  END;
  DBMS_OUTPUT.PUT_LINE('PASS invalid_period_range_rejected');

  -- 4. Полный экспорт и обратный импорт в чистый портфель сохраняют семантику
  pkg_csv.export_transactions(token_value,p1,NULL,NULL,row_count,fx_skipped,exported);
  assert_true(row_count=4 AND fx_skipped=2,'full_export_counts_operations_and_fx');
  pkg_csv.preview(token_value,p2,'roundtrip.csv',exported,batch_rt);
  pkg_csv.validate_batch(token_value,batch_rt);
  pkg_csv.commit_batch(token_value,batch_rt);
  SELECT SUM(CASE WHEN type IN ('Deposit','Sell') THEN gross_amount ELSE -gross_amount END-fee_amount)
    INTO cash_val FROM transactions WHERE portfolio_id=p2;
  SELECT average_buy_price INTO avg_val FROM assets WHERE portfolio_id=p2 AND instrument_id=instrument_id_value;
  SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=p2 AND operation_order=1;
  assert_true(cash_val=4695.25 AND ABS(avg_val-(332.90/3))<0.000001 AND n=1,
    'roundtrip_import_into_new_portfolio_preserves_semantics');

  -- 5. Повторный импорт экспортированного файла в исходный портфель не создаёт дублей
  pkg_csv.preview(token_value,p1,'reimport-same.csv',exported,batch_same);
  pkg_csv.validate_batch(token_value,batch_same);
  SELECT COUNT(*) INTO n FROM import_rows WHERE batch_id=batch_same AND validation_status='Invalid';
  assert_true(n=4,'reimport_into_same_portfolio_blocked_on_validation');
  BEGIN
    pkg_csv.commit_batch(token_value,batch_same);
    RAISE_APPLICATION_ERROR(-20692,'reimport_into_same_portfolio_committed');
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE NOT IN (-1,-20600) THEN RAISE; END IF;
  END;
  SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=p1;
  assert_true(n=6,'reimport_into_same_portfolio_blocked_without_duplicates');
  free_lob(exported);

  -- 6. Чужой инвестор отклонён
  BEGIN
    pkg_csv.export_transactions(other_token,p1,NULL,NULL,row_count,fx_skipped,exported);
    RAISE_APPLICATION_ERROR(-20693,'non_owner_export_accepted');
  EXCEPTION WHEN OTHERS THEN
    free_lob(exported);
    IF SQLCODE<>-20600 THEN RAISE; END IF;
  END;
  DBMS_OUTPUT.PUT_LINE('PASS non_owner_export_rejected');

  ROLLBACK TO csv_export_fixture;
EXCEPTION WHEN OTHERS THEN
  free_lob(exported); free_lob(empty_csv); free_lob(period_csv);
  ROLLBACK TO csv_export_fixture;
  RAISE;
END;
/

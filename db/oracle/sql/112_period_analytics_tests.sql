WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
DECLARE
  user_id_value RAW(16):=SYS_GUID();
  other_user_id RAW(16):=SYS_GUID();
  inst_usd RAW(16):=SYS_GUID();
  inst_eur RAW(16):=SYS_GUID();
  inst_noprice RAW(16):=SYS_GUID();
  token_value VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  other_token VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  p1 RAW(16); p2 RAW(16); p3 RAW(16);
  tx_buy RAW(16); tx_tmp RAW(16);
  t_usd VARCHAR2(40):='PA_U_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,10);
  t_eur VARCHAR2(40):='PA_E_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,10);
  t_np VARCHAR2(40):='PA_N_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,10);
  res_clob CLOB;
  res_obj JSON_OBJECT_T;
  issues_arr JSON_ARRAY_T;
  series_arr JSON_ARRAY_T;
  PROCEDURE free_lob(p_lob IN OUT CLOB) IS
  BEGIN
    IF p_lob IS NOT NULL AND DBMS_LOB.ISTEMPORARY(p_lob)=1 THEN DBMS_LOB.FREETEMPORARY(p_lob); END IF;
    p_lob:=NULL;
  END;
  PROCEDURE assert_true(p_value BOOLEAN,p_name VARCHAR2) IS
  BEGIN
    IF p_value IS NULL OR NOT p_value THEN RAISE_APPLICATION_ERROR(-20790,p_name); END IF;
    DBMS_OUTPUT.PUT_LINE('PASS '||p_name);
  END;
BEGIN
  SAVEPOINT period_fixture;
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(user_id_value,'pa_'||LOWER(RAWTOHEX(user_id_value)),'Period fixture','PrivateInvestor','fixture-not-a-password-hash','Active');
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(other_user_id,'pa_other_'||LOWER(RAWTOHEX(other_user_id)),'Other investor','PrivateInvestor','fixture-not-a-password-hash','Active');
  INSERT INTO auth_sessions(id,user_id,token_hash,created_at,expires_at)
    VALUES(SYS_GUID(),user_id_value,DBMS_CRYPTO.HASH(HEXTORAW(token_value),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP,SYSTIMESTAMP+INTERVAL '1' HOUR);
  INSERT INTO auth_sessions(id,user_id,token_hash,created_at,expires_at)
    VALUES(SYS_GUID(),other_user_id,DBMS_CRYPTO.HASH(HEXTORAW(other_token),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP,SYSTIMESTAMP+INTERVAL '1' HOUR);

  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_usd,t_usd,'USD Fixture','Stock','USD');
  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_eur,t_eur,'EUR Fixture','Stock','EUR');
  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_noprice,t_np,'No Price Fixture','Stock','USD');

  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_usd,TIMESTAMP '2024-04-01 20:00:00 +00:00',100,'USD','FIXTURE');
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_usd,TIMESTAMP '2024-04-02 20:00:00 +00:00',110,'USD','FIXTURE');

  -- 1. Пополнение и вывод не искажают прибыль и TWR
  pkg_portfolios.create_portfolio(token_value,'Period TWR','USD',NULL,NULL,p1);
  pkg_portfolios.post_cash(token_value,p1,'Deposit',TIMESTAMP '2024-04-01 08:00:00 +00:00',1000,'USD',0,tx_tmp,0);
  pkg_portfolios.post_trade(token_value,p1,inst_usd,'Buy',TIMESTAMP '2024-04-01 09:00:00 +00:00',10,100,0,tx_buy,0);
  pkg_portfolios.post_cash(token_value,p1,'Deposit',TIMESTAMP '2024-04-03 08:00:00 +00:00',9000,'USD',0,tx_tmp,0);
  pkg_portfolios.post_cash(token_value,p1,'Withdrawal',TIMESTAMP '2024-04-04 08:00:00 +00:00',5000,'USD',0,tx_tmp,0);

  pkg_analytics.portfolio_period_analytics(token_value,p1,DATE '2024-04-01',DATE '2024-04-03',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  assert_true(res_obj.get_number('end_value')=10100
    AND res_obj.get_number('net_external_flows')=10000
    AND res_obj.get_number('pnl')=100
    AND ABS(res_obj.get_number('roi_percent')-1)<0.000001
    AND ABS(res_obj.get_number('twr_percent')-10)<0.000001,
    'deposit_is_not_profit_and_twr_isolates_external_flows');
  free_lob(res_clob);

  pkg_analytics.portfolio_period_analytics(token_value,p1,DATE '2024-04-01',DATE '2024-04-04',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  series_arr:=res_obj.get_array('series');
  assert_true(series_arr.get_size=4
    AND res_obj.get_number('end_value')=5100
    AND res_obj.get_number('net_external_flows')=5000
    AND res_obj.get_number('pnl')=100
    AND ABS(res_obj.get_number('roi_percent')-2)<0.000001
    AND ABS(res_obj.get_number('twr_percent')-10)<0.000001,
    'withdrawal_does_not_create_fake_loss');
  free_lob(res_clob);

  -- 2. Правка прошлой сделки пересчитывает периодную аналитику
  pkg_portfolios.update_transaction(token_value,tx_buy,TIMESTAMP '2024-04-01 09:00:00 +00:00',5,100,500,0,0);
  pkg_analytics.portfolio_period_analytics(token_value,p1,DATE '2024-04-01',DATE '2024-04-04',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  assert_true(res_obj.get_number('end_value')=5050 AND res_obj.get_number('pnl')=50,
    'past_trade_edit_recomputes_period_analytics');
  free_lob(res_clob);

  -- 3. Мультивалютный портфель: обмен с комиссией не считается внешним потоком
  INSERT INTO exchange_rates(rate_date,from_currency,to_currency,rate,source)
    VALUES(DATE '2024-05-01','EUR','USD',1.2,'FIXTURE');
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_eur,TIMESTAMP '2024-05-01 20:00:00 +00:00',50,'EUR','FIXTURE');
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_eur,TIMESTAMP '2024-05-02 20:00:00 +00:00',55,'EUR','FIXTURE');

  pkg_portfolios.create_portfolio(token_value,'Period FX','USD',NULL,NULL,p2);
  pkg_portfolios.post_cash(token_value,p2,'Deposit',TIMESTAMP '2024-05-01 08:00:00 +00:00',1000,'USD',0,tx_tmp,0);
  pkg_portfolios.post_exchange(token_value,p2,TIMESTAMP '2024-05-01 09:00:00 +00:00','USD','EUR',120,100,5);
  pkg_portfolios.post_trade(token_value,p2,inst_eur,'Buy',TIMESTAMP '2024-05-01 10:00:00 +00:00',2,50,0,tx_tmp,0);

  pkg_analytics.portfolio_period_analytics(token_value,p2,DATE '2024-05-01',DATE '2024-05-02',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  -- на 02.05: USD = 1000 - 120 - 5 = 875; EUR актив = 2 * 55 * 1.2 = 132 USD; итого 1007; поток = 1000; P&L = 7
  assert_true(ABS(res_obj.get_number('end_value')-1007)<0.000001
    AND res_obj.get_number('net_external_flows')=1000
    AND ABS(res_obj.get_number('pnl')-7)<0.000001,
    'fx_exchange_and_multicurrency_valuation_with_fee');
  free_lob(res_clob);

  -- 4. Отсутствие цены даёт NULL метрики и список проблем вместо выдуманного нуля
  pkg_portfolios.create_portfolio(token_value,'Period Missing','USD',NULL,NULL,p3);
  pkg_portfolios.post_cash(token_value,p3,'Deposit',TIMESTAMP '2024-06-01 08:00:00 +00:00',500,'USD',0,tx_tmp,0);
  pkg_portfolios.post_trade(token_value,p3,inst_noprice,'Buy',TIMESTAMP '2024-06-01 09:00:00 +00:00',2,100,0,tx_tmp,0);

  pkg_analytics.portfolio_period_analytics(token_value,p3,DATE '2024-06-01',DATE '2024-06-02',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  issues_arr:=res_obj.get_array('issues');
  assert_true(res_obj.get_number('missing_count')>=1
    AND res_obj.get('end_value').is_null
    AND res_obj.get('pnl').is_null
    AND res_obj.get('twr_percent').is_null
    AND issues_arr.get_size>=1,
    'missing_price_or_fx_returns_null_metrics_and_issues');
  free_lob(res_clob);

  -- 5. Чужой пользователь отклонён
  BEGIN
    pkg_analytics.portfolio_period_analytics(other_token,p1,DATE '2024-04-01',DATE '2024-04-04',res_clob);
    RAISE_APPLICATION_ERROR(-20791,'non_owner_analytics_accepted');
  EXCEPTION WHEN OTHERS THEN
    free_lob(res_clob);
    IF SQLCODE<>-20722 THEN RAISE; END IF;
  END;
  DBMS_OUTPUT.PUT_LINE('PASS non_owner_rejected');

  ROLLBACK TO period_fixture;
EXCEPTION WHEN OTHERS THEN
  free_lob(res_clob);
  ROLLBACK TO period_fixture;
  RAISE;
END;
/

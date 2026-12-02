WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;
DECLARE
  user_id_val RAW(16):=SYS_GUID();
  token_val VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  inst_stock RAW(16):=SYS_GUID();
  inst_crypto RAW(16):=SYS_GUID();
  inst_novol RAW(16):=SYS_GUID();
  p_stock RAW(16); p_mixed RAW(16); p_incomplete RAW(16);
  tx_tmp RAW(16);
  res_clob CLOB;
  res_obj JSON_OBJECT_T;
  risk_obj JSON_OBJECT_T;
  cur SYS_REFCURSOR;

  v_id VARCHAR2(32); v_ticker VARCHAR2(255); v_curr VARCHAR2(3); v_source VARCHAR2(255);
  v_from DATE; v_to DATE; v_total NUMBER; v_vol_bars NUMBER; v_miss_bars NUMBER;
  v_total_vol NUMBER; v_vwap NUMBER; v_latest NUMBER; v_vs_vwap NUMBER; v_basis VARCHAR2(32); v_status VARCHAR2(32);

  PROCEDURE free_lob(p_lob IN OUT CLOB) IS
  BEGIN
    IF p_lob IS NOT NULL AND DBMS_LOB.ISTEMPORARY(p_lob)=1 THEN DBMS_LOB.FREETEMPORARY(p_lob); END IF;
    p_lob:=NULL;
  END;
  PROCEDURE assert_true(p_ok BOOLEAN,p_name VARCHAR2) IS
  BEGIN
    IF p_ok IS NULL OR NOT p_ok THEN RAISE_APPLICATION_ERROR(-20993,p_name); END IF;
    DBMS_OUTPUT.PUT_LINE('PASS '||p_name);
  END;
BEGIN
  SAVEPOINT risk_vwap_fixture;
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(user_id_val,'rv_'||LOWER(RAWTOHEX(user_id_val)),'Risk VWAP fixture','PrivateInvestor','fixture-hash','Active');
  INSERT INTO auth_sessions(user_id,token_hash,expires_at)
    VALUES(user_id_val,DBMS_CRYPTO.HASH(HEXTORAW(token_val),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP+INTERVAL '1' HOUR);

  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_stock,'RV_STK_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,6),'Fixture Stock','Stock','USD');
  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_crypto,'RV_CRY_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,6),'Fixture Crypto','Cryptocurrency','USD');
  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_novol,'RV_NVL_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,6),'Fixture NoVol','Stock','USD');

  -- 5 торговых дней пн..пт + сб/вс для проверки 252 календаря и точных формул (выбор: пн 2024-07-01 .. пт 2024-07-05)
  -- Цены Stock: 07-01=100, 07-02=110 (+10%), 07-03=99 (-10%), 07-04=99 (0%), 07-05=108.9 (+10%), 07-06=108.9 (сб), 07-07=108.9 (вс)
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source,bar_open_time_utc,volume,open_price,high_price,low_price)
    VALUES(inst_stock,TIMESTAMP '2024-07-01 20:00:00 +00:00',100,'USD','Alpaca',TIMESTAMP '2024-07-01 13:30:00 +00:00',100,100,103,99);
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source,bar_open_time_utc,volume,open_price,high_price,low_price)
    VALUES(inst_stock,TIMESTAMP '2024-07-02 20:00:00 +00:00',110,'USD','Alpaca',TIMESTAMP '2024-07-02 13:30:00 +00:00',200,100,113,100);
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source,bar_open_time_utc,volume,open_price,high_price,low_price)
    VALUES(inst_stock,TIMESTAMP '2024-07-03 20:00:00 +00:00',99,'USD','Alpaca',TIMESTAMP '2024-07-03 13:30:00 +00:00',100,110,110,98);
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_stock,TIMESTAMP '2024-07-04 20:00:00 +00:00',99,'USD','Alpaca');
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_stock,TIMESTAMP '2024-07-05 20:00:00 +00:00',108.9,'USD','Alpaca');

  -- Портфель акций + крупный вывод в среду (не должен создавать фейковую просадку)
  pkg_portfolios.create_portfolio(token_val,'Stock Risk','USD',NULL,NULL,p_stock);
  pkg_portfolios.post_cash(token_val,p_stock,'Deposit',TIMESTAMP '2024-07-01 08:00:00 +00:00',2000,'USD',0,tx_tmp,0);
  pkg_portfolios.post_trade(token_val,p_stock,inst_stock,'Buy',TIMESTAMP '2024-07-01 10:00:00 +00:00',10,100,0,tx_tmp,0);
  pkg_portfolios.post_cash(token_val,p_stock,'Withdrawal',TIMESTAMP '2024-07-03 08:00:00 +00:00',500,'USD',0,tx_tmp,0);

  -- 1. Без настроенной безрисковой ставки: волатильность и MDD есть, sharpe_ratio = NULL
  pkg_analytics.portfolio_period_analytics(token_val,p_stock,DATE '2024-07-01',DATE '2024-07-07',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  risk_obj:=res_obj.get_object('risk');
  assert_true(risk_obj.get_string('calculation_status')='OBSERVED_PORTFOLIO_SERIES'
    AND risk_obj.get_string('calendar_mode')='TRADING_252'
    AND risk_obj.get_number('periods_per_year')=252
    AND risk_obj.get_string('risk_free_status')='MISSING_RISK_FREE_RATE'
    AND risk_obj.get('sharpe_ratio').is_null
    AND risk_obj.get_number('volatility_annual_percent')>0
    AND risk_obj.get_number('max_drawdown_percent')>0
    AND risk_obj.get_string('mdd_peak_date')='2024-07-02'
    AND risk_obj.get_string('mdd_trough_date')='2024-07-03',
    'portfolio_risk_missing_rf_computes_vol_and_mdd_without_sharpe');
  free_lob(res_clob);

  -- 2. С настроенной ставкой 5% в несовпадающей валюте EUR -> RISK_FREE_CURRENCY_MISMATCH
  pkg_workspace.save_settings(token_val,'Alpaca','NBRB',5,'EUR');
  pkg_analytics.portfolio_period_analytics(token_val,p_stock,DATE '2024-07-01',DATE '2024-07-07',res_clob);
  risk_obj:=JSON_OBJECT_T.parse(res_clob).get_object('risk');
  assert_true(risk_obj.get_string('risk_free_status')='RISK_FREE_CURRENCY_MISMATCH'
    AND risk_obj.get('sharpe_ratio').is_null,
    'portfolio_risk_currency_mismatch_blocks_sharpe');
  free_lob(res_clob);

  -- 3. С настроенной ставкой 5% в USD -> Sharpe считается
  pkg_workspace.save_settings(token_val,'Alpaca','NBRB',5,'USD');
  pkg_analytics.portfolio_period_analytics(token_val,p_stock,DATE '2024-07-01',DATE '2024-07-07',res_clob);
  risk_obj:=JSON_OBJECT_T.parse(res_clob).get_object('risk');
  assert_true(risk_obj.get_string('risk_free_status')='CONFIGURED'
    AND NOT risk_obj.get('sharpe_ratio').is_null,
    'portfolio_risk_configured_rf_computes_sharpe');
  free_lob(res_clob);

  -- 4. Смешанный портфель (Stock + Cryptocurrency) -> MIXED_365, periods_per_year=365
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_crypto,TIMESTAMP '2024-07-01 20:00:00 +00:00',50,'USD','Binance');
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_crypto,TIMESTAMP '2024-07-02 20:00:00 +00:00',55,'USD','Binance');
  pkg_portfolios.create_portfolio(token_val,'Mixed Risk','USD',NULL,NULL,p_mixed);
  pkg_portfolios.post_cash(token_val,p_mixed,'Deposit',TIMESTAMP '2024-07-01 08:00:00 +00:00',1000,'USD',0,tx_tmp,0);
  pkg_portfolios.post_trade(token_val,p_mixed,inst_stock,'Buy',TIMESTAMP '2024-07-01 09:00:00 +00:00',2,100,0,tx_tmp,0);
  pkg_portfolios.post_trade(token_val,p_mixed,inst_crypto,'Buy',TIMESTAMP '2024-07-01 10:00:00 +00:00',2,50,0,tx_tmp,0);
  pkg_analytics.portfolio_period_analytics(token_val,p_mixed,DATE '2024-07-01',DATE '2024-07-04',res_clob);
  risk_obj:=JSON_OBJECT_T.parse(res_clob).get_object('risk');
  assert_true(risk_obj.get_string('calendar_mode')='MIXED_365'
    AND risk_obj.get_number('periods_per_year')=365
    AND risk_obj.get_number('return_count')=4,
    'portfolio_mixed_calendar_uses_365');
  free_lob(res_clob);

  -- 5. Портфель без котировок -> INCOMPLETE_VALUATION_DATA
  pkg_portfolios.create_portfolio(token_val,'Incomplete Risk','USD',NULL,NULL,p_incomplete);
  pkg_portfolios.post_cash(token_val,p_incomplete,'Deposit',TIMESTAMP '2024-07-01 08:00:00 +00:00',500,'USD',0,tx_tmp,0);
  pkg_portfolios.post_trade(token_val,p_incomplete,inst_novol,'Buy',TIMESTAMP '2024-07-01 09:00:00 +00:00',1,100,0,tx_tmp,0);
  pkg_analytics.portfolio_period_analytics(token_val,p_incomplete,DATE '2024-07-01',DATE '2024-07-04',res_clob);
  risk_obj:=JSON_OBJECT_T.parse(res_clob).get_object('risk');
  assert_true(risk_obj.get_string('calculation_status')='INCOMPLETE_VALUATION_DATA'
    AND risk_obj.get('volatility_annual_percent').is_null
    AND risk_obj.get('max_drawdown_percent').is_null,
    'portfolio_risk_incomplete_data_returns_null');
  free_lob(res_clob);

  -- 6. VWAP полный: TP1=(103+99+100)/3=100.6666667*100; TP2=(113+100+110)/3=107.6666667*200; сумма=31600 / 300 = 105.3333333
  pkg_analytics.instrument_vwap(token_val,inst_stock,DATE '2024-07-01',DATE '2024-07-02',NULL,cur);
  FETCH cur INTO v_id,v_ticker,v_curr,v_source,v_from,v_to,v_total,v_vol_bars,v_miss_bars,v_total_vol,v_vwap,v_latest,v_vs_vwap,v_basis,v_status;
  assert_true(cur%FOUND AND v_status='COMPLETE' AND v_basis='TYPICAL_HLC3' AND v_total=2 AND v_vol_bars=2 AND v_miss_bars=0
    AND v_total_vol=300 AND ABS(v_vwap-(100*302/3+200*323/3)/300)<0.0001 AND v_latest=110,
    'vwap_complete_ohlcv_formula_exact');
  CLOSE cur;

  -- 7. VWAP частичный (07-01..07-05: 3 с объёмом, 2 без объёма)
  pkg_analytics.instrument_vwap(token_val,inst_stock,DATE '2024-07-01',DATE '2024-07-05','Alpaca',cur);
  FETCH cur INTO v_id,v_ticker,v_curr,v_source,v_from,v_to,v_total,v_vol_bars,v_miss_bars,v_total_vol,v_vwap,v_latest,v_vs_vwap,v_basis,v_status;
  assert_true(cur%FOUND AND v_status='PARTIAL_VOLUME' AND v_total=5 AND v_vol_bars=3 AND v_miss_bars=2 AND v_vwap IS NOT NULL,
    'vwap_partial_volume_status');
  CLOSE cur;

  -- 8. VWAP без объёмов -> MISSING_VOLUME, vwap=NULL
  INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source)
    VALUES(inst_novol,TIMESTAMP '2024-07-01 20:00:00 +00:00',50,'USD','Manual');
  pkg_analytics.instrument_vwap(token_val,inst_novol,DATE '2024-07-01',DATE '2024-07-05',NULL,cur);
  FETCH cur INTO v_id,v_ticker,v_curr,v_source,v_from,v_to,v_total,v_vol_bars,v_miss_bars,v_total_vol,v_vwap,v_latest,v_vs_vwap,v_basis,v_status;
  assert_true(cur%FOUND AND v_status='MISSING_VOLUME' AND v_vwap IS NULL AND v_total=1 AND v_vol_bars=0,
    'vwap_missing_volume_is_null');
  CLOSE cur;

  -- 9. VWAP пустой период -> NO_PRICE_DATA
  pkg_analytics.instrument_vwap(token_val,inst_novol,DATE '2024-08-01',DATE '2024-08-05',NULL,cur);
  FETCH cur INTO v_id,v_ticker,v_curr,v_source,v_from,v_to,v_total,v_vol_bars,v_miss_bars,v_total_vol,v_vwap,v_latest,v_vs_vwap,v_basis,v_status;
  assert_true(cur%FOUND AND v_status='NO_PRICE_DATA' AND v_vwap IS NULL AND v_total=0,
    'vwap_no_price_data_status');
  CLOSE cur;

  ROLLBACK TO risk_vwap_fixture;
EXCEPTION WHEN OTHERS THEN
  free_lob(res_clob);
  IF cur%ISOPEN THEN CLOSE cur; END IF;
  ROLLBACK TO risk_vwap_fixture;
  RAISE;
END;
/

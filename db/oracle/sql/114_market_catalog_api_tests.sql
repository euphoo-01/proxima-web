WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;
DECLARE
  investor RAW(16):=SYS_GUID();
  token_value VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  id1 RAW(16); id2 RAW(16);
  created1 NUMBER; created2 NUMBER;
  total_cnt NUMBER;
  cur SYS_REFCURSOR;
  err_code NUMBER:=0;
  v_ticker VARCHAR2(20):='NV_T_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,8);
  v_row_id VARCHAR2(32); v_row_ticker VARCHAR2(255); v_row_name VARCHAR2(255);
  v_row_type VARCHAR2(255); v_row_curr VARCHAR2(3); v_row_exch VARCHAR2(255);
  v_row_isin VARCHAR2(255); v_row_lp NUMBER; v_row_lt TIMESTAMP WITH TIME ZONE; v_row_ls VARCHAR2(255);
  PROCEDURE assert_true(p_ok BOOLEAN,p_name VARCHAR2) IS
  BEGIN
    IF p_ok IS NULL OR NOT p_ok THEN RAISE_APPLICATION_ERROR(-20992,p_name); END IF;
    DBMS_OUTPUT.PUT_LINE('PASS '||p_name);
  END;
BEGIN
  SAVEPOINT market_api_fixture;
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(investor,'mkt_'||LOWER(RAWTOHEX(investor)),'Market fixture','PrivateInvestor','fixture-hash','Active');
  INSERT INTO auth_sessions(user_id,token_hash,expires_at)
    VALUES(investor,DBMS_CRYPTO.HASH(HEXTORAW(token_value),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP+INTERVAL '1' HOUR);

  -- 1. Инвестор может подгрузить новый инструмент по API и получить идемпотентный повтор
  pkg_market.ensure_catalog_instrument(token_value,v_ticker,'Dynamic API Test Corp','Stock','USD','NASDAQ',NULL,'Alpaca',id1,created1);
  assert_true(id1 IS NOT NULL AND created1=1,'ensure_catalog_creates_new_instrument');
  pkg_market.ensure_catalog_instrument(token_value,v_ticker,'Other Name','Stock','USD','NYSE',NULL,'Alpaca',id2,created2);
  assert_true(id2=id1 AND created2=0,'ensure_catalog_is_idempotent');

  -- 2. Неразрешённая категория отклоняется
  BEGIN
    pkg_market.ensure_catalog_instrument(token_value,'BAD_'||v_ticker,'Unsupported Bond','Bond','USD','NYSE',NULL,'Alpaca',id2,created2);
  EXCEPTION WHEN OTHERS THEN err_code:=SQLCODE; END;
  assert_true(err_code=-20700,'ensure_catalog_rejects_unknown_category');

  -- 3. Внешний провайдер сохраняет OHLCV-бар и обновляет quote_cache
  pkg_market.upsert_provider_price(token_value,id1,TIMESTAMP '2026-11-10 21:00:00 +00:00',142.5,'USD','Alpaca',
    TIMESTAMP '2026-11-10 00:00:00 +00:00',1200000,140,145,139);

  err_code:=0;
  BEGIN
    pkg_market.upsert_provider_price(token_value,id1,TIMESTAMP '2026-11-11 21:00:00 +00:00',143,'USD','ArbitrarySource');
  EXCEPTION WHEN OTHERS THEN err_code:=SQLCODE; END;
  assert_true(err_code=-20700,'upsert_provider_price_rejects_non_whitelisted_source');

  -- 4. Внешний провайдер курсов НБРБ
  pkg_market.upsert_provider_exchange_rate(token_value,DATE '2026-11-10','USD','BYN',3.285,'NBRB');
  err_code:=0;
  BEGIN
    pkg_market.upsert_provider_exchange_rate(token_value,DATE '2026-11-10','USD','BYN',3.3,'ManualHack');
  EXCEPTION WHEN OTHERS THEN err_code:=SQLCODE; END;
  assert_true(err_code=-20700,'upsert_provider_rate_rejects_non_nbrb');

  -- 5. Поиск каталога возвращает новый инструмент с ценой из quote_cache
  pkg_market.search_instruments(token_value,v_ticker,'Stock','USD',0,20,total_cnt,cur);
  FETCH cur INTO v_row_id,v_row_ticker,v_row_name,v_row_type,v_row_curr,v_row_exch,v_row_isin,v_row_lp,v_row_lt,v_row_ls;
  assert_true(cur%FOUND AND total_cnt=1 AND v_row_id=RAWTOHEX(id1) AND v_row_lp=142.5 AND v_row_ls='Alpaca',
    'search_instruments_returns_cached_quote');
  CLOSE cur;

  -- 6. Получение карточки по ID
  pkg_market.get_instrument_by_id(token_value,id1,cur);
  FETCH cur INTO v_row_id,v_row_ticker,v_row_name,v_row_type,v_row_curr,v_row_exch,v_row_isin,v_row_lp,v_row_lt,v_row_ls;
  assert_true(cur%FOUND AND v_row_ticker=UPPER(v_ticker),'get_instrument_by_id_ok');
  CLOSE cur;

  ROLLBACK TO market_api_fixture;
EXCEPTION WHEN OTHERS THEN
  IF cur%ISOPEN THEN CLOSE cur; END IF;
  ROLLBACK TO market_api_fixture;
  RAISE;
END;
/

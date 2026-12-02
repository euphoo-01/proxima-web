WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;
DECLARE
  inv_id RAW(16):=SYS_GUID();
  other_id RAW(16):=SYS_GUID();
  adm_id RAW(16):=SYS_GUID();
  tok VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  other_tok VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  adm_tok VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  inst_stk RAW(16):=SYS_GUID();
  inst_cry RAW(16):=SYS_GUID();
  inst_open RAW(16):=SYS_GUID();
  p1 RAW(16); p2 RAW(16); p3 RAW(16);
  tx_tmp RAW(16);
  res_clob CLOB;
  res_obj JSON_OBJECT_T;
  sec_obj JSON_OBJECT_T;
  cry_obj JSON_OBJECT_T;
  issues_arr JSON_ARRAY_T;
  events_arr JSON_ARRAY_T;
  err_code NUMBER:=0;

  PROCEDURE free_lob(p_lob IN OUT CLOB) IS
  BEGIN
    IF p_lob IS NOT NULL AND DBMS_LOB.ISTEMPORARY(p_lob)=1 THEN DBMS_LOB.FREETEMPORARY(p_lob); END IF;
    p_lob:=NULL;
  END;
  PROCEDURE assert_true(p_ok BOOLEAN,p_name VARCHAR2) IS
  BEGIN
    IF p_ok IS NULL OR NOT p_ok THEN RAISE_APPLICATION_ERROR(-20994,p_name); END IF;
    DBMS_OUTPUT.PUT_LINE('PASS '||p_name);
  END;
BEGIN
  SAVEPOINT tax_fixture;
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(inv_id,'tax_'||LOWER(RAWTOHEX(inv_id)),'Tax investor','PrivateInvestor','hash','Active');
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(other_id,'tax_o_'||LOWER(RAWTOHEX(other_id)),'Other','PrivateInvestor','hash','Active');
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(adm_id,'tax_a_'||LOWER(RAWTOHEX(adm_id)),'Admin','Admin','hash','Active');
  INSERT INTO auth_sessions(user_id,token_hash,expires_at)
    VALUES(inv_id,DBMS_CRYPTO.HASH(HEXTORAW(tok),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP+INTERVAL '1' HOUR);
  INSERT INTO auth_sessions(user_id,token_hash,expires_at)
    VALUES(other_id,DBMS_CRYPTO.HASH(HEXTORAW(other_tok),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP+INTERVAL '1' HOUR);
  INSERT INTO auth_sessions(user_id,token_hash,expires_at)
    VALUES(adm_id,DBMS_CRYPTO.HASH(HEXTORAW(adm_tok),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP+INTERVAL '1' HOUR);

  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_stk,'TX_S_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,6),'Tax Stock','Stock','USD');
  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_cry,'TX_C_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,6),'Tax Crypto','Cryptocurrency','USD');
  INSERT INTO instruments(id,ticker,name,type,currency) VALUES(inst_open,'TX_O_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,6),'Tax Open','Stock','USD');

  -- Очищаем и задаём изолированные курсы на 2023 год (в тестовом 2023 году не пересекается с внешними данными)
  DELETE FROM exchange_rates WHERE rate_date BETWEEN DATE '2023-01-01' AND DATE '2023-12-31';
  INSERT INTO exchange_rates(rate_date,from_currency,to_currency,rate,source) VALUES(DATE '2023-01-10','USD','BYN',2.5,'NBRB');
  INSERT INTO exchange_rates(rate_date,from_currency,to_currency,rate,source) VALUES(DATE '2023-03-15','USD','BYN',3.0,'NBRB');

  -- 1. Stock: покупка 10 шт по 100 USD (2023-01-10 @ 2.5 -> 2500 BYN)
  --           продажа 5 шт по 150 USD (2023-03-16, fallback курс 2023-03-15 @ 3.0 -> 2250 BYN, себест 1250 BYN, +1000 BYN)
  --           продажа 5 шт по 80 USD (2023-03-16 @ 3.0 -> 1200 BYN, себест 1250 BYN, -50 BYN)
  --           Итого база Stock = 950 BYN, налог 13% = 123.50 BYN
  pkg_portfolios.create_portfolio(tok,'Tax Full','USD',NULL,NULL,p1);
  pkg_portfolios.post_cash(tok,p1,'Deposit',TIMESTAMP '2023-01-10 08:00:00 +00:00',2000,'USD',0,tx_tmp,0);
  pkg_portfolios.post_trade(tok,p1,inst_stk,'Buy',TIMESTAMP '2023-01-10 10:00:00 +00:00',10,100,0,tx_tmp,0);
  pkg_portfolios.post_trade(tok,p1,inst_stk,'Sell',TIMESTAMP '2023-03-16 10:00:00 +00:00',5,150,0,tx_tmp,0);
  pkg_portfolios.post_trade(tok,p1,inst_stk,'Sell',TIMESTAMP '2023-03-16 11:00:00 +00:00',5,80,0,tx_tmp,0);
  -- + Crypto: покупка 1 по 100 USD @ 2.5 = 250 BYN, продажа 1 по 200 USD @ 3.0 = 600 BYN, прибыль = 350 BYN (13% = 45.50 BYN)
  pkg_portfolios.post_trade(tok,p1,inst_cry,'Buy',TIMESTAMP '2023-01-10 12:00:00 +00:00',1,100,0,tx_tmp,0);
  pkg_portfolios.post_trade(tok,p1,inst_cry,'Sell',TIMESTAMP '2023-03-16 12:00:00 +00:00',1,200,0,tx_tmp,0);

  pkg_tax.calculate_portfolio_tax(tok,p1,2023,'INDIVIDUAL','FOREIGN_13',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  sec_obj:=res_obj.get_object('securities');
  cry_obj:=res_obj.get_object('crypto');
  events_arr:=res_obj.get_array('events');
  assert_true(res_obj.get_string('status')='COMPLETE'
    AND res_obj.get_number('issues_count')=0
    AND ABS(sec_obj.get_number('taxable_base_byn')-950)<0.01
    AND ABS(sec_obj.get_number('tax_due_byn')-123.5)<0.01
    AND ABS(cry_obj.get_number('tax_due_byn')-45.5)<0.01
    AND ABS(res_obj.get_number('available_tax_due_byn')-169)<0.01
    AND TREAT(events_arr.get(0) AS JSON_OBJECT_T).get_boolean('used_fallback_rate')=TRUE,
    'tax_full_byn_fifo_and_fallback_rate');
  free_lob(res_clob);

  -- 2. Режим HTP_EXEMPT обнуляет налог по крипто
  pkg_tax.calculate_portfolio_tax(tok,p1,2023,'INDIVIDUAL','HTP_EXEMPT',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  cry_obj:=res_obj.get_object('crypto');
  assert_true(cry_obj.get_boolean('exempt_applied')=TRUE
    AND cry_obj.get_number('tax_due_byn')=0
    AND ABS(res_obj.get_number('available_tax_due_byn')-123.5)<0.01,
    'tax_crypto_htp_exemption');
  free_lob(res_clob);

  -- 3. Неполные данные: нет курса на дату покупки в 2022 -> INCOMPLETE при продаже в 2023 (missing_buy_fx)
  pkg_portfolios.create_portfolio(tok,'Tax Incomplete FX','USD',NULL,NULL,p2);
  pkg_portfolios.post_cash(tok,p2,'Deposit',TIMESTAMP '2022-05-01 08:00:00 +00:00',5000,'USD',0,tx_tmp,0);
  pkg_portfolios.post_trade(tok,p2,inst_stk,'Buy',TIMESTAMP '2022-05-01 10:00:00 +00:00',2,100,0,tx_tmp,0);
  DELETE FROM exchange_rates WHERE rate_date<=DATE '2022-05-01' AND (from_currency='USD' OR to_currency='USD');
  pkg_portfolios.post_trade(tok,p2,inst_stk,'Sell',TIMESTAMP '2023-03-16 10:00:00 +00:00',2,150,0,tx_tmp,0);

  pkg_tax.calculate_portfolio_tax(tok,p2,2023,'INDIVIDUAL','FOREIGN_13',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  issues_arr:=res_obj.get_array('issues');
  assert_true(res_obj.get_string('status')='INCOMPLETE'
    AND res_obj.get_number('excluded_sell_events')=1
    AND res_obj.get_number('available_taxable_base_byn')=0
    AND issues_arr.get_size=1
    AND TREAT(issues_arr.get(0) AS JSON_OBJECT_T).get_string('kind')='missing_buy_fx'
    AND TREAT(issues_arr.get(0) AS JSON_OBJECT_T).get_string('action_target')='rates',
    'tax_missing_buy_fx_excludes_sell_instead_of_zero_cost');
  free_lob(res_clob);

  -- 4. Начальный остаток без истории покупок -> incomplete_opening_history
  p3:=SYS_GUID();
  INSERT INTO portfolios(id,owner_user_id,name,base_currency) VALUES(p3,inv_id,'Tax Opening','USD');
  INSERT INTO assets(portfolio_id,instrument_id,quantity) VALUES(p3,inst_open,5);
  pkg_tax.calculate_portfolio_tax(tok,p3,2023,'INDIVIDUAL','FOREIGN_13',res_clob);
  res_obj:=JSON_OBJECT_T.parse(res_clob);
  issues_arr:=res_obj.get_array('issues');
  assert_true(res_obj.get_string('status')='INCOMPLETE'
    AND TREAT(issues_arr.get(0) AS JSON_OBJECT_T).get_string('kind')='incomplete_opening_history'
    AND TREAT(issues_arr.get(0) AS JSON_OBJECT_T).get_string('action_target')='trades',
    'tax_opening_position_without_history_flagged');
  free_lob(res_clob);

  -- 5. Чужой пользователь и админ отклоняются
  BEGIN
    pkg_tax.calculate_portfolio_tax(other_tok,p1,2023,'INDIVIDUAL','FOREIGN_13',res_clob);
  EXCEPTION WHEN OTHERS THEN err_code:=SQLCODE; END;
  assert_true(err_code=-20742,'tax_foreign_portfolio_rejected');

  err_code:=0;
  BEGIN
    pkg_tax.calculate_portfolio_tax(adm_tok,p1,2023,'INDIVIDUAL','FOREIGN_13',res_clob);
  EXCEPTION WHEN OTHERS THEN err_code:=SQLCODE; END;
  assert_true(err_code=-20740,'tax_admin_role_rejected');

  ROLLBACK TO tax_fixture;
EXCEPTION WHEN OTHERS THEN
  free_lob(res_clob);
  ROLLBACK TO tax_fixture;
  RAISE;
END;
/

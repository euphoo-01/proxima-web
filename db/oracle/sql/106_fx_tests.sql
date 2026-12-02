WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;
DECLARE
  investor RAW(16):=SYS_GUID(); administrator RAW(16):=SYS_GUID();
  token_value VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  admin_token VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  portfolio_value RAW(16); tx RAW(16); debit_id RAW(16); instrument_value RAW(16);
  friday TIMESTAMP WITH TIME ZONE:=TIMESTAMP '2000-01-07 12:00:00 +00:00';
  saturday TIMESTAMP WITH TIME ZONE:=TIMESTAMP '2000-01-08 12:00:00 +00:00';
  monday TIMESTAMP WITH TIME ZONE:=TIMESTAMP '2000-01-10 12:00:00 +00:00';
  c SYS_REFCURSOR; currency_code VARCHAR2(3); credited_currency VARCHAR2(3); balance NUMBER;
  debit NUMBER; credit NUMBER; fee NUMBER; exchange_time TIMESTAMP WITH TIME ZONE;
  n NUMBER; code NUMBER;

  PROCEDURE require(ok BOOLEAN,label VARCHAR2) IS
  BEGIN
    IF ok IS NULL OR NOT ok THEN RAISE_APPLICATION_ERROR(-20996,label); END IF;
  END;

  PROCEDURE fixture_user(user_id RAW,role_name VARCHAR2,token_text VARCHAR2) IS
  BEGIN
    INSERT INTO users(id,login,display_name,role,password_hash,account_status)
      VALUES(user_id,'fx-'||RAWTOHEX(user_id),'FX fixture',role_name,'not-a-login-credential','Active');
    INSERT INTO auth_sessions(user_id,token_hash,expires_at)
      VALUES(user_id,DBMS_CRYPTO.HASH(HEXTORAW(token_text),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP+INTERVAL '1' HOUR);
  END;

  PROCEDURE assert_balances IS
  BEGIN
    pkg_portfolios.get_balances(token_value,portfolio_value,c);
    FETCH c INTO currency_code,balance;
    require(c%FOUND AND currency_code='USD' AND balance=28,'usd_debit_includes_source_currency_fee');
    FETCH c INTO currency_code,balance;
    require(c%FOUND AND currency_code='XAA' AND balance=90,'credit_uses_actual_amount');
    FETCH c INTO currency_code,balance;
    require(c%NOTFOUND,'exactly_two_currency_balances');
    CLOSE c;
  END;

  PROCEDURE assert_valuation(expected_total NUMBER, expected_missing NUMBER) IS
    base_currency VARCHAR2(3); valuation_time TIMESTAMP WITH TIME ZONE;
    total_value NUMBER; cash_value NUMBER; position_value NUMBER; external_value NUMBER;
    pnl NUMBER; roi NUMBER; missing_count NUMBER; issues CLOB; details CLOB;
    rate_date VARCHAR2(10); rate_kind VARCHAR2(16); fx_count NUMBER;
  BEGIN
    pkg_analytics.snapshot_as_of(token_value,portfolio_value,saturday,c);
    FETCH c INTO base_currency,valuation_time,total_value,cash_value,position_value,external_value,pnl,roi,missing_count,issues,details;
    require(c%FOUND AND base_currency='XAA' AND valuation_time=saturday AND missing_count=expected_missing,
      'valuation_returns_requested_time_base_and_missing_count');
    CLOSE c;

    IF expected_total IS NULL THEN
      require(total_value IS NULL AND cash_value IS NULL AND position_value IS NULL,'missing_rate_has_no_fabricated_total');
      SELECT COUNT(*) INTO fx_count FROM JSON_TABLE(issues,'$[*]' COLUMNS(kind VARCHAR2(40) PATH '$.kind'))
        WHERE kind IN ('cash_fx','asset_fx','external_flow_fx');
      require(fx_count=3,'missing_history_reports_cash_position_and_external_flow');
    ELSE
      require(total_value=expected_total AND cash_value=104 AND position_value=55 AND external_value=100,
        'weekend_valuation_uses_inverse_rate_and_excludes_exchange_legs_from_external_flows');
      SELECT COUNT(*),MIN(rate_date),MIN(rate_kind) INTO fx_count,rate_date,rate_kind
        FROM JSON_TABLE(details,'$[*]' COLUMNS(kind VARCHAR2(40) PATH '$.kind',currency_code VARCHAR2(3) PATH '$.currency',
          rate_date VARCHAR2(10) PATH '$.fx.date',rate_kind VARCHAR2(16) PATH '$.fx.kind'))
        WHERE currency_code='USD' AND kind IN ('cash','asset');
      require(fx_count=2 AND rate_date='2000-01-07' AND rate_kind='inverse','valuation_explains_friday_inverse_rate');
    END IF;
  END;
BEGIN
  SAVEPOINT fx_fixture;
  fixture_user(investor,'PrivateInvestor',token_value);
  fixture_user(administrator,'Admin',admin_token);
  INSERT INTO currencies(code,name,symbol) VALUES('XAA','Rollback FX fixture','XAA');
  pkg_market.save_instrument(admin_token,instrument_value,'FX-'||RAWTOHEX(investor),'FX fixture','Stock','USD',NULL,NULL);
  pkg_portfolios.create_portfolio(token_value,'FX fixture','XAA',NULL,NULL,portfolio_value);
  pkg_portfolios.post_cash_entry(token_value,portfolio_value,'Deposit',friday,200,'USD',tx);
  pkg_portfolios.post_trade_entry(token_value,portfolio_value,instrument_value,'Buy',friday,2,35,0,tx);
  pkg_market.put_price(admin_token,instrument_value,friday,55,'USD','FX_FIXTURE');
  pkg_market.put_price(admin_token,instrument_value,monday,999,'USD','FX_FIXTURE');

  pkg_portfolios.post_exchange(token_value,portfolio_value,friday,' usd ','xaa',100,90,2);
  assert_balances;
  SELECT id INTO debit_id FROM transactions WHERE portfolio_id=portfolio_value AND type='FxDebit';
  SELECT COUNT(*) INTO n FROM transactions d JOIN transactions v
    ON v.portfolio_id=d.portfolio_id AND v.external_id=d.external_id AND v.operation_order=d.operation_order+1
    WHERE d.id=debit_id AND v.type='FxCredit' AND d.fee_amount=2 AND v.fee_amount=0;
  require(n=1,'exchange_has_two_linked_ordered_legs');
  pkg_portfolios.get_exchange_history(token_value,portfolio_value,c);
  FETCH c INTO exchange_time,currency_code,debit,credited_currency,credit,fee;
  require(c%FOUND AND exchange_time=friday AND currency_code='USD' AND credited_currency='XAA'
    AND debit=100 AND credit=90 AND fee=2,'exchange_history_groups_actual_amounts');
  FETCH c INTO exchange_time,currency_code,debit,credited_currency,credit,fee;
  require(c%NOTFOUND,'one_grouped_exchange');
  CLOSE c;
  DBMS_OUTPUT.PUT_LINE('PASS exchange_posts_linked_amounts_and_source_commission');

  code:=0;
  BEGIN
    pkg_portfolios.post_exchange(token_value,portfolio_value,saturday,'USD','XAA',27,21,2);
  EXCEPTION WHEN OTHERS THEN code:=SQLCODE; END;
  require(code=-20109,'commission_causes_insufficient_funds_rejection');
  code:=0;
  BEGIN
    pkg_portfolios.remove_transaction(token_value,debit_id);
  EXCEPTION WHEN OTHERS THEN code:=SQLCODE; END;
  require(code=-20104,'single_exchange_leg_cannot_be_deleted');
  assert_balances;
  SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=portfolio_value AND type IN ('FxDebit','FxCredit');
  require(n=2,'rejected_exchange_keeps_both_original_legs');
  SELECT COUNT(*) INTO n FROM audit_log WHERE user_id=investor AND action='ExchangePosted'
    AND JSON_VALUE(metadata_json,'$.after.debit.fee_amount' RETURNING NUMBER)=2;
  require(n=1,'failed_exchange_does_not_append_audit');
  DBMS_OUTPUT.PUT_LINE('PASS exchange_rejection_is_atomic_and_preserves_audit');

  pkg_market.put_exchange_rate(admin_token,DATE '2000-01-10','USD','XAA',0.9,'FX_FIXTURE');
  assert_valuation(NULL,3);
  DBMS_OUTPUT.PUT_LINE('PASS valuation_rejects_future_rate_and_reports_missing');
  pkg_market.put_exchange_rate(admin_token,DATE '2000-01-07','XAA','USD',2,'FX_FIXTURE');
  assert_valuation(159,0);
  assert_balances;
  DBMS_OUTPUT.PUT_LINE('PASS weekend_valuation_uses_inverse_rate_and_keeps_cash_unchanged');
  ROLLBACK TO fx_fixture;
EXCEPTION WHEN OTHERS THEN ROLLBACK; RAISE;
END;
/

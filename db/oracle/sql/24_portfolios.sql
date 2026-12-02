WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
CREATE OR REPLACE PACKAGE pkg_portfolios AUTHID DEFINER AS
  PROCEDURE list_portfolios(p_token VARCHAR2,p_result OUT SYS_REFCURSOR);
  PROCEDURE create_portfolio(p_token VARCHAR2,p_name VARCHAR2,p_base_currency VARCHAR2,p_description VARCHAR2,p_client_label VARCHAR2,p_id OUT RAW);
  PROCEDURE update_portfolio(p_token VARCHAR2,p_id RAW,p_name VARCHAR2,p_description VARCHAR2,p_client_label VARCHAR2);
  PROCEDURE archive_portfolio(p_token VARCHAR2,p_id RAW);
  PROCEDURE list_assets(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR);
  PROCEDURE list_dashboard_assets(p_token VARCHAR2,p_portfolio_id RAW,
    p_base_currency OUT VARCHAR2,p_result OUT SYS_REFCURSOR);
  PROCEDURE list_transactions(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR);
  PROCEDURE post_cash(p_token VARCHAR2,p_portfolio_id RAW,p_type VARCHAR2,p_trade_date TIMESTAMP WITH TIME ZONE,p_amount NUMBER,p_currency VARCHAR2,p_fee_amount NUMBER,p_id OUT RAW,p_operation_order NUMBER DEFAULT 0);
  PROCEDURE post_cash_entry(p_token VARCHAR2,p_portfolio_id RAW,p_type VARCHAR2,
    p_trade_date TIMESTAMP WITH TIME ZONE,p_amount NUMBER,p_currency VARCHAR2,p_id OUT RAW);
  PROCEDURE post_exchange(p_token VARCHAR2,p_portfolio_id RAW,p_trade_date TIMESTAMP WITH TIME ZONE,
    p_from VARCHAR2,p_to VARCHAR2,p_debit NUMBER,p_credit NUMBER,p_fee NUMBER);
  PROCEDURE get_exchange_history(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR);
  PROCEDURE get_cash_activity(p_token VARCHAR2,p_portfolio_id RAW,
    p_balances OUT SYS_REFCURSOR,p_operations OUT SYS_REFCURSOR);
  PROCEDURE post_trade_entry(p_token VARCHAR2,p_portfolio_id RAW,p_instrument_id RAW,p_type VARCHAR2,
    p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_fee_amount NUMBER,p_id OUT RAW);
  PROCEDURE get_trade_activity(p_token VARCHAR2,p_portfolio_id RAW,p_fifo_complete OUT NUMBER,
    p_positions OUT SYS_REFCURSOR,p_balances OUT SYS_REFCURSOR,p_results OUT SYS_REFCURSOR);
  PROCEDURE post_trade(p_token VARCHAR2,p_portfolio_id RAW,p_instrument_id RAW,p_type VARCHAR2,p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_fee_amount NUMBER,p_id OUT RAW,p_operation_order NUMBER DEFAULT 0);
  PROCEDURE update_transaction(p_token VARCHAR2,p_transaction_id RAW,p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_gross_amount NUMBER,p_fee_amount NUMBER,p_operation_order NUMBER DEFAULT NULL);
  PROCEDURE remove_transaction(p_token VARCHAR2,p_transaction_id RAW);
  PROCEDURE correct_history_entry(p_token VARCHAR2,p_portfolio_id RAW,p_transaction_id RAW,
    p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_cash_amount NUMBER,
    p_fee_amount NUMBER,p_operation_order NUMBER);
  PROCEDURE delete_history_entry(p_token VARCHAR2,p_portfolio_id RAW,p_transaction_id RAW);
  PROCEDURE get_balances(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR);
  PROCEDURE get_realized_pnl(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR);
END pkg_portfolios;
/
CREATE OR REPLACE PACKAGE BODY pkg_portfolios AS
  FUNCTION actor(p_token VARCHAR2) RETURN RAW IS
    result RAW(16); role_value VARCHAR2(255);
  BEGIN
    pkg_auth.begin_request(p_token); result:=pkg_auth.current_user_id;
    SELECT role INTO role_value FROM users WHERE id=result;
    IF role_value NOT IN ('PrivateInvestor','FinancialConsultant') THEN RAISE_APPLICATION_ERROR(-20400,'Investor or consultant role required'); END IF;
    RETURN result;
  END;
  PROCEDURE owned(p_user RAW,p_id RAW,p_lock BOOLEAN DEFAULT FALSE) IS
    owner_value RAW(16); archived NUMBER;
  BEGIN
    IF p_lock THEN
      SELECT owner_user_id,is_archived INTO owner_value,archived FROM portfolios WHERE id=p_id FOR UPDATE;
    ELSE
      SELECT owner_user_id,is_archived INTO owner_value,archived FROM portfolios WHERE id=p_id;
    END IF;
    IF owner_value<>p_user OR archived<>0 THEN RAISE_APPLICATION_ERROR(-20401,'Portfolio unavailable'); END IF;
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20401,'Portfolio unavailable');
  END;
  PROCEDURE valid_label(p_user RAW,p_label VARCHAR2) IS
    role_value VARCHAR2(255);
  BEGIN
    SELECT role INTO role_value FROM users WHERE id=p_user;
    IF TRIM(p_label) IS NOT NULL AND role_value<>'FinancialConsultant' THEN RAISE_APPLICATION_ERROR(-20402,'Client label requires consultant role'); END IF;
  END;
  FUNCTION details(p_id RAW) RETURN CLOB IS
    result CLOB;
  BEGIN
    SELECT JSON_OBJECT('name' VALUE name,'description' VALUE description,'client_label' VALUE client_label,
      'base_currency' VALUE base_currency,'is_archived' VALUE is_archived RETURNING CLOB)
      INTO result FROM portfolios WHERE id=p_id;
    RETURN result;
  END;
  PROCEDURE audit_change(p_user RAW,p_action VARCHAR2,p_id RAW,p_before CLOB,p_after CLOB) IS
  BEGIN
    INSERT INTO audit_log(user_id,action,timestamp,metadata_json)
      VALUES(p_user,p_action,SYSTIMESTAMP,JSON_OBJECT('portfolio_id' VALUE RAWTOHEX(p_id),
        'before' VALUE p_before FORMAT JSON,'after' VALUE p_after FORMAT JSON RETURNING CLOB));
  END;
  PROCEDURE list_portfolios(p_token VARCHAR2,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
  BEGIN
    user_value:=actor(p_token);
    OPEN p_result FOR SELECT RAWTOHEX(id) AS portfolio_id,name,description,client_label,base_currency,is_archived,created_at,updated_at
      FROM portfolios WHERE owner_user_id=user_value AND is_archived=0 ORDER BY created_at,id;
  END;
  PROCEDURE validate_portfolio_fields(p_name VARCHAR2,p_description VARCHAR2,p_client_label VARCHAR2) IS
  BEGIN
    IF TRIM(p_name) IS NULL THEN
      RAISE_APPLICATION_ERROR(-20403,'Portfolio name required');
    END IF;
    IF LENGTH(TRIM(p_name))>255 OR LENGTH(p_description)>2000 OR LENGTH(TRIM(p_client_label))>255 THEN
      RAISE_APPLICATION_ERROR(-20405,'Portfolio field exceeds its maximum length');
    END IF;
  END;
  PROCEDURE create_portfolio(p_token VARCHAR2,p_name VARCHAR2,p_base_currency VARCHAR2,p_description VARCHAR2,p_client_label VARCHAR2,p_id OUT RAW) IS
    user_value RAW(16); currency_value currencies.code%TYPE;
  BEGIN
    SAVEPOINT portfolio_api; user_value:=actor(p_token); valid_label(user_value,p_client_label);
    validate_portfolio_fields(p_name,p_description,p_client_label);
    BEGIN
      SELECT code INTO currency_value FROM currencies WHERE code=UPPER(TRIM(p_base_currency));
    EXCEPTION WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20404,'Unknown portfolio base currency');
    END;
    pkg_ledger.create_portfolio(user_value,p_name,currency_value,p_id);
    UPDATE portfolios SET description=p_description,client_label=TRIM(p_client_label) WHERE id=p_id;
    audit_change(user_value,'PortfolioDetailsCreated',p_id,NULL,details(p_id));
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; p_id:=NULL; RAISE;
  END;
  PROCEDURE update_portfolio(p_token VARCHAR2,p_id RAW,p_name VARCHAR2,p_description VARCHAR2,p_client_label VARCHAR2) IS
    user_value RAW(16); before_value CLOB;
  BEGIN
    SAVEPOINT portfolio_api; user_value:=actor(p_token); owned(user_value,p_id,TRUE); valid_label(user_value,p_client_label);
    validate_portfolio_fields(p_name,p_description,p_client_label);
    before_value:=details(p_id);
    UPDATE portfolios SET name=TRIM(p_name),description=p_description,client_label=TRIM(p_client_label),updated_at=SYSTIMESTAMP WHERE id=p_id;
    audit_change(user_value,'PortfolioUpdated',p_id,before_value,details(p_id));
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; RAISE;
  END;
  PROCEDURE archive_portfolio(p_token VARCHAR2,p_id RAW) IS
    user_value RAW(16); before_value CLOB;
  BEGIN
    SAVEPOINT portfolio_api; user_value:=actor(p_token); owned(user_value,p_id,TRUE); before_value:=details(p_id);
    UPDATE portfolios SET is_archived=1,updated_at=SYSTIMESTAMP WHERE id=p_id;
    audit_change(user_value,'PortfolioArchived',p_id,before_value,details(p_id));
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; RAISE;
  END;
  PROCEDURE list_assets(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
  BEGIN
    user_value:=actor(p_token); owned(user_value,p_portfolio_id);
    OPEN p_result FOR SELECT RAWTOHEX(a.id) AS asset_id,RAWTOHEX(a.instrument_id) AS instrument_id,
      i.ticker,i.name,i.currency,a.quantity,a.average_buy_price,a.current_price,a.is_archived
      FROM assets a JOIN instruments i ON i.id=a.instrument_id WHERE a.portfolio_id=p_portfolio_id ORDER BY i.ticker,a.id;
  END;
  PROCEDURE list_dashboard_assets(p_token VARCHAR2,p_portfolio_id RAW,
    p_base_currency OUT VARCHAR2,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
    as_of_time TIMESTAMP WITH TIME ZONE:=SYSTIMESTAMP;
  BEGIN
    user_value:=actor(p_token);
    BEGIN
      SELECT base_currency INTO p_base_currency FROM portfolios
        WHERE id=p_portfolio_id AND owner_user_id=user_value AND is_archived=0;
    EXCEPTION WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20401,'Portfolio unavailable');
    END;

    OPEN p_result FOR
      SELECT RAWTOHEX(a.id) AS asset_id,i.ticker,i.name,i.type AS instrument_type,
        i.currency,a.quantity,
        q.price AS current_price,q.timestamp AS current_price_time,
        previous_quote.price AS previous_price,previous_quote.price_time_utc AS previous_price_time,
        COALESCE((SELECT JSON_ARRAYAGG(t.name ORDER BY t.name,t.id RETURNING CLOB)
          FROM asset_tags atg JOIN tags t ON t.id=atg.tag_id
          WHERE atg.asset_id=a.id AND t.owner_user_id=user_value),TO_CLOB('[]')) AS tags_json
      FROM assets a
      JOIN portfolios p ON p.id=a.portfolio_id
      JOIN instruments i ON i.id=a.instrument_id
      LEFT JOIN quote_cache q ON q.instrument_id=i.id AND q.currency=i.currency
        AND q.price>0 AND q.timestamp<=as_of_time
      OUTER APPLY (
        SELECT h.price,h.price_time_utc
        FROM asset_prices h
        WHERE h.instrument_id=i.id AND h.currency=i.currency AND h.price>0
          AND h.price_time_utc<=q.timestamp-INTERVAL '1' DAY
        ORDER BY h.price_time_utc DESC,NLSSORT(h.source,'NLS_SORT=BINARY'),h.id
        FETCH FIRST 1 ROW ONLY
      ) previous_quote
      WHERE p.id=p_portfolio_id AND p.owner_user_id=user_value AND p.is_archived=0 AND a.is_archived=0
      ORDER BY i.ticker,a.id;
  END;
  PROCEDURE list_transactions(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
  BEGIN
    user_value:=actor(p_token); owned(user_value,p_portfolio_id);
    OPEN p_result FOR SELECT RAWTOHEX(id) AS transaction_id,RAWTOHEX(asset_id) AS asset_id,type,trade_date,
      quantity,price,gross_amount,currency,fee_amount,tax_amount,broker,external_id,operation_order
      FROM transactions WHERE portfolio_id=p_portfolio_id ORDER BY trade_date,operation_order,id;
  END;
  FUNCTION next_operation_order(p_portfolio_id RAW,p_trade_date TIMESTAMP WITH TIME ZONE) RETURN NUMBER IS
    result NUMBER;
  BEGIN
    SELECT NVL(MAX(operation_order)+1,0) INTO result FROM transactions
      WHERE portfolio_id=p_portfolio_id AND SYS_EXTRACT_UTC(trade_date)=SYS_EXTRACT_UTC(p_trade_date);
    RETURN result;
  END;

  FUNCTION fifo_history_complete(p_portfolio_id RAW) RETURN NUMBER IS
    missing_count NUMBER;
  BEGIN
    SELECT COUNT(*) INTO missing_count FROM assets a
      LEFT JOIN (
        SELECT asset_id,SUM(CASE type WHEN 'Buy' THEN quantity ELSE -quantity END) AS history_quantity
        FROM transactions WHERE portfolio_id=p_portfolio_id AND type IN ('Buy','Sell') GROUP BY asset_id
      ) h ON h.asset_id=a.id
      WHERE a.portfolio_id=p_portfolio_id AND a.quantity<>NVL(h.history_quantity,0);
    RETURN CASE WHEN missing_count=0 THEN 1 ELSE 0 END;
  END;

  PROCEDURE post_cash(p_token VARCHAR2,p_portfolio_id RAW,p_type VARCHAR2,p_trade_date TIMESTAMP WITH TIME ZONE,p_amount NUMBER,p_currency VARCHAR2,p_fee_amount NUMBER,p_id OUT RAW,p_operation_order NUMBER DEFAULT 0) IS
    user_value RAW(16);
  BEGIN
    SAVEPOINT portfolio_api; user_value:=actor(p_token); owned(user_value,p_portfolio_id,TRUE);
    IF fifo_history_complete(p_portfolio_id)=0 THEN
      RAISE_APPLICATION_ERROR(-20408,'Starting positions require purchase history before replay');
    END IF;
    pkg_ledger.post_cash(user_value,p_portfolio_id,p_type,p_trade_date,p_amount,p_currency,p_fee_amount,p_id,p_operation_order);
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; p_id:=NULL; RAISE;
  END;
  PROCEDURE post_cash_entry(p_token VARCHAR2,p_portfolio_id RAW,p_type VARCHAR2,
    p_trade_date TIMESTAMP WITH TIME ZONE,p_amount NUMBER,p_currency VARCHAR2,p_id OUT RAW) IS
    user_value RAW(16);
    currency_value currencies.code%TYPE;
  BEGIN
    SAVEPOINT portfolio_api;
    user_value:=actor(p_token);
    owned(user_value,p_portfolio_id,TRUE);
    IF p_trade_date IS NULL OR p_trade_date>SYSTIMESTAMP OR p_amount IS NULL OR ROUND(p_amount,10)<=0
      OR p_amount>=POWER(10,18) OR p_amount<>ROUND(p_amount,10) THEN
      RAISE_APPLICATION_ERROR(-20406,'Invalid cash amount or operation date');
    END IF;
    BEGIN
      SELECT code INTO currency_value FROM currencies WHERE code=UPPER(TRIM(p_currency));
    EXCEPTION WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20404,'Unknown cash currency');
    END;
    IF fifo_history_complete(p_portfolio_id)=0 THEN
      RAISE_APPLICATION_ERROR(-20408,'Starting positions require purchase history before replay');
    END IF;
    pkg_ledger.post_cash(user_value,p_portfolio_id,p_type,p_trade_date,p_amount,currency_value,0,p_id,
      next_operation_order(p_portfolio_id,p_trade_date));
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; p_id:=NULL; RAISE;
  END;
  PROCEDURE post_exchange(p_token VARCHAR2,p_portfolio_id RAW,p_trade_date TIMESTAMP WITH TIME ZONE,
    p_from VARCHAR2,p_to VARCHAR2,p_debit NUMBER,p_credit NUMBER,p_fee NUMBER) IS
    actor_id RAW(16); currency_count PLS_INTEGER;
    from_code VARCHAR2(32767):=UPPER(TRIM(p_from)); to_code VARCHAR2(32767):=UPPER(TRIM(p_to));
  BEGIN
    SAVEPOINT exchange_api;
    actor_id:=actor(p_token);
    owned(actor_id,p_portfolio_id,TRUE);
    IF from_code IS NULL OR to_code IS NULL OR from_code=to_code OR LENGTH(from_code)<>3 OR LENGTH(to_code)<>3
      OR p_trade_date IS NULL OR p_trade_date>SYSTIMESTAMP OR p_debit IS NULL OR p_credit IS NULL OR p_fee IS NULL
      OR p_debit<=0 OR p_credit<=0 OR p_fee<0 OR GREATEST(p_debit,p_credit,p_fee)>=POWER(10,18)
      OR p_debit<>ROUND(p_debit,10) OR p_credit<>ROUND(p_credit,10) OR p_fee<>ROUND(p_fee,10) THEN
      RAISE_APPLICATION_ERROR(-20409,'Distinct currencies, nonfuture date and valid actual amounts required');
    END IF;
    SELECT COUNT(*) INTO currency_count FROM currencies WHERE code IN (from_code,to_code);
    IF currency_count<>2 THEN RAISE_APPLICATION_ERROR(-20404,'Unknown exchange currency'); END IF;
    IF fifo_history_complete(p_portfolio_id)=0 THEN
      RAISE_APPLICATION_ERROR(-20408,'Starting positions require purchase history before replay');
    END IF;
    pkg_ledger.post_exchange(actor_id,p_portfolio_id,p_trade_date,from_code,to_code,p_debit,p_credit,p_fee,
      next_operation_order(p_portfolio_id,p_trade_date));
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO exchange_api; RAISE;
  END;
  PROCEDURE get_exchange_history(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR) IS
    actor_id RAW(16);
  BEGIN
    actor_id:=actor(p_token);
    owned(actor_id,p_portfolio_id);
    OPEN p_result FOR SELECT d.trade_date,d.currency,d.gross_amount,c.currency,c.gross_amount,d.fee_amount
      FROM transactions d JOIN transactions c ON c.portfolio_id=d.portfolio_id AND c.external_id=d.external_id AND c.type='FxCredit'
      WHERE d.portfolio_id=p_portfolio_id AND d.type='FxDebit' ORDER BY d.trade_date DESC,d.operation_order DESC;
  END;
  PROCEDURE get_cash_activity(p_token VARCHAR2,p_portfolio_id RAW,
    p_balances OUT SYS_REFCURSOR,p_operations OUT SYS_REFCURSOR) IS
    user_value RAW(16);
  BEGIN
    user_value:=actor(p_token);
    owned(user_value,p_portfolio_id);
    pkg_ledger.get_balances(user_value,p_portfolio_id,p_balances);
    OPEN p_operations FOR
      SELECT RAWTOHEX(id) AS transaction_id,type,trade_date,currency,gross_amount
      FROM transactions WHERE portfolio_id=p_portfolio_id AND type IN ('Deposit','Withdrawal')
      ORDER BY trade_date DESC,operation_order DESC,id DESC;
  END;
  PROCEDURE post_trade_entry(p_token VARCHAR2,p_portfolio_id RAW,p_instrument_id RAW,p_type VARCHAR2,
    p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_fee_amount NUMBER,p_id OUT RAW) IS
    user_value RAW(16);
  BEGIN
    SAVEPOINT portfolio_api;
    user_value:=actor(p_token);
    owned(user_value,p_portfolio_id,TRUE);
    IF p_trade_date IS NULL OR p_trade_date>SYSTIMESTAMP OR p_quantity IS NULL OR p_price IS NULL
      OR p_fee_amount IS NULL OR p_quantity<=0 OR p_price<=0 OR p_fee_amount<0
      OR GREATEST(p_quantity,p_price,p_fee_amount)>=POWER(10,18)
      OR p_quantity<>ROUND(p_quantity,10) OR p_price<>ROUND(p_price,10) OR p_fee_amount<>ROUND(p_fee_amount,10)
      OR ROUND(p_quantity*p_price,10)>=POWER(10,18) OR ROUND(p_quantity*p_price,10)<=0 THEN
      RAISE_APPLICATION_ERROR(-20407,'Invalid date, quantity, unit price, commission or rounded gross amount');
    END IF;
    IF fifo_history_complete(p_portfolio_id)=0 THEN
      RAISE_APPLICATION_ERROR(-20408,'Starting positions require purchase history for FIFO');
    END IF;
    pkg_ledger.post_trade(user_value,p_portfolio_id,p_instrument_id,p_type,p_trade_date,p_quantity,p_price,
      p_fee_amount,p_id,next_operation_order(p_portfolio_id,p_trade_date));
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; p_id:=NULL; RAISE;
  END;
  PROCEDURE get_trade_activity(p_token VARCHAR2,p_portfolio_id RAW,p_fifo_complete OUT NUMBER,
    p_positions OUT SYS_REFCURSOR,p_balances OUT SYS_REFCURSOR,p_results OUT SYS_REFCURSOR) IS
    user_value RAW(16);
    history_complete NUMBER;
  BEGIN
    user_value:=actor(p_token);
    owned(user_value,p_portfolio_id,TRUE);
    history_complete:=fifo_history_complete(p_portfolio_id);
    p_fifo_complete:=history_complete;
    pkg_ledger.get_balances(user_value,p_portfolio_id,p_balances);
    OPEN p_positions FOR
      SELECT RAWTOHEX(a.id) AS asset_id,i.ticker,i.name,i.currency,a.quantity,
        CASE WHEN history_complete=1 THEN a.average_buy_price END AS average_buy_price,a.is_archived
      FROM assets a JOIN instruments i ON i.id=a.instrument_id
      WHERE a.portfolio_id=p_portfolio_id
      ORDER BY i.ticker,a.id;
    IF history_complete=1 THEN
      pkg_ledger.get_realized_pnl(user_value,p_portfolio_id,p_results);
    ELSE
      OPEN p_results FOR SELECT CAST(NULL AS VARCHAR2(32)),CAST(NULL AS VARCHAR2(32)),CAST(NULL AS VARCHAR2(3)),
        CAST(NULL AS TIMESTAMP WITH TIME ZONE),CAST(NULL AS NUMBER),CAST(NULL AS NUMBER),CAST(NULL AS NUMBER)
        FROM dual WHERE 1=0;
    END IF;
  END;
  PROCEDURE post_trade(p_token VARCHAR2,p_portfolio_id RAW,p_instrument_id RAW,p_type VARCHAR2,p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_fee_amount NUMBER,p_id OUT RAW,p_operation_order NUMBER DEFAULT 0) IS
    user_value RAW(16);
  BEGIN
    SAVEPOINT portfolio_api; user_value:=actor(p_token); owned(user_value,p_portfolio_id,TRUE);
    IF fifo_history_complete(p_portfolio_id)=0 THEN
      RAISE_APPLICATION_ERROR(-20408,'Starting positions require purchase history for FIFO');
    END IF;
    pkg_ledger.post_trade(user_value,p_portfolio_id,p_instrument_id,p_type,p_trade_date,p_quantity,p_price,p_fee_amount,p_id,p_operation_order);
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; p_id:=NULL; RAISE;
  END;
  PROCEDURE update_transaction(p_token VARCHAR2,p_transaction_id RAW,p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_gross_amount NUMBER,p_fee_amount NUMBER,p_operation_order NUMBER DEFAULT NULL) IS
    user_value RAW(16); portfolio_value RAW(16);
  BEGIN
    SAVEPOINT portfolio_api; user_value:=actor(p_token);
    SELECT portfolio_id INTO portfolio_value FROM transactions WHERE id=p_transaction_id;
    owned(user_value,portfolio_value);
    pkg_ledger.update_transaction(user_value,p_transaction_id,p_trade_date,p_quantity,p_price,p_gross_amount,p_fee_amount,p_operation_order);
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; RAISE;
  END;
  PROCEDURE remove_transaction(p_token VARCHAR2,p_transaction_id RAW) IS
    user_value RAW(16); portfolio_value RAW(16);
  BEGIN
    SAVEPOINT portfolio_api; user_value:=actor(p_token);
    SELECT portfolio_id INTO portfolio_value FROM transactions WHERE id=p_transaction_id;
    owned(user_value,portfolio_value); pkg_ledger.remove_transaction(user_value,p_transaction_id);
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO portfolio_api; RAISE;
  END;
  FUNCTION history_entry_type(p_token VARCHAR2,p_portfolio_id RAW,p_transaction_id RAW) RETURN VARCHAR2 IS
    user_value RAW(16);
    type_value transactions.type%TYPE;
  BEGIN
    user_value:=actor(p_token);
    owned(user_value,p_portfolio_id,TRUE);
    IF fifo_history_complete(p_portfolio_id)=0 THEN
      RAISE_APPLICATION_ERROR(-20408,'Starting positions require purchase history before replay');
    END IF;
    SELECT type INTO type_value FROM transactions WHERE id=p_transaction_id AND portfolio_id=p_portfolio_id;
    IF type_value NOT IN ('Buy','Sell','Deposit','Withdrawal') THEN
      RAISE_APPLICATION_ERROR(-20104,'Unsupported operation type');
    END IF;
    RETURN type_value;
  END;
  PROCEDURE correct_history_entry(p_token VARCHAR2,p_portfolio_id RAW,p_transaction_id RAW,
    p_trade_date TIMESTAMP WITH TIME ZONE,p_quantity NUMBER,p_price NUMBER,p_cash_amount NUMBER,
    p_fee_amount NUMBER,p_operation_order NUMBER) IS
    type_value transactions.type%TYPE;
    quantity_value NUMBER:=0;
    price_value NUMBER:=0;
    gross_value NUMBER;
  BEGIN
    SAVEPOINT history_entry_api;
    type_value:=history_entry_type(p_token,p_portfolio_id,p_transaction_id);
    IF type_value IN ('Buy','Sell') THEN
      quantity_value:=p_quantity;
      price_value:=p_price;
      gross_value:=ROUND(quantity_value*price_value,10);
    ELSE
      gross_value:=p_cash_amount;
    END IF;
    IF p_trade_date IS NULL OR p_trade_date>SYSTIMESTAMP OR quantity_value IS NULL OR price_value IS NULL
      OR gross_value IS NULL OR p_fee_amount IS NULL OR gross_value<=0 OR p_fee_amount<0
      OR GREATEST(quantity_value,price_value,gross_value,p_fee_amount)>=POWER(10,18)
      OR quantity_value<>ROUND(quantity_value,10) OR price_value<>ROUND(price_value,10)
      OR gross_value<>ROUND(gross_value,10) OR p_fee_amount<>ROUND(p_fee_amount,10)
      OR (type_value IN ('Buy','Sell') AND (quantity_value<=0 OR price_value<=0)) THEN
      RAISE_APPLICATION_ERROR(-20407,'Invalid history entry date or amounts');
    END IF;
    update_transaction(p_token,p_transaction_id,p_trade_date,quantity_value,price_value,gross_value,
      p_fee_amount,p_operation_order);
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO history_entry_api; RAISE;
  END;
  PROCEDURE delete_history_entry(p_token VARCHAR2,p_portfolio_id RAW,p_transaction_id RAW) IS
    type_value transactions.type%TYPE;
  BEGIN
    SAVEPOINT history_entry_api;
    type_value:=history_entry_type(p_token,p_portfolio_id,p_transaction_id);
    remove_transaction(p_token,p_transaction_id);
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO history_entry_api; RAISE;
  END;
  PROCEDURE get_balances(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
  BEGIN
    user_value:=actor(p_token); owned(user_value,p_portfolio_id);
    pkg_ledger.get_balances(user_value,p_portfolio_id,p_result);
  END;
  PROCEDURE get_realized_pnl(p_token VARCHAR2,p_portfolio_id RAW,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
  BEGIN
    user_value:=actor(p_token); owned(user_value,p_portfolio_id);
    pkg_ledger.get_realized_pnl(user_value,p_portfolio_id,p_result);
  END;
END pkg_portfolios;
/

WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
CREATE OR REPLACE PACKAGE pkg_analytics AUTHID DEFINER AS
  PROCEDURE snapshot_as_of(p_token VARCHAR2,p_portfolio_id RAW,p_as_of TIMESTAMP WITH TIME ZONE,p_result OUT SYS_REFCURSOR);
  PROCEDURE instrument_risk(p_token VARCHAR2,p_instrument_id RAW,p_from_date DATE,p_to_date DATE,
    p_source VARCHAR2,p_periods_per_year NUMBER,p_risk_free_percent NUMBER,p_result OUT SYS_REFCURSOR);
  PROCEDURE portfolio_period_analytics(p_token VARCHAR2,p_portfolio_id RAW,
    p_from_date DATE,p_to_date DATE,p_result OUT CLOB);
  PROCEDURE instrument_vwap(p_token VARCHAR2,p_instrument_id RAW,p_from_date DATE,p_to_date DATE,
    p_source VARCHAR2 DEFAULT NULL,p_result OUT SYS_REFCURSOR);
END pkg_analytics;
/
CREATE OR REPLACE PACKAGE BODY pkg_analytics AS
  FUNCTION pair_rate(p_from VARCHAR2,p_to VARCHAR2,p_day DATE,p_detail OUT VARCHAR2) RETURN NUMBER IS
    rate_value NUMBER; date_value DATE; source_value VARCHAR2(255); direction_value VARCHAR2(16);
  BEGIN
    IF p_from=p_to THEN p_detail:='{"kind":"identity","rate":1}'; RETURN 1; END IF;
    SELECT converted_rate,rate_date,source,direction INTO rate_value,date_value,source_value,direction_value FROM (
      SELECT rate AS converted_rate,rate_date,source,'direct' AS direction,0 AS priority,id
        FROM exchange_rates WHERE from_currency=p_from AND to_currency=p_to AND rate_date<=TRUNC(p_day) AND rate>0
      UNION ALL
      SELECT 1/rate,rate_date,source,'inverse',1,id
        FROM exchange_rates WHERE from_currency=p_to AND to_currency=p_from AND rate_date<=TRUNC(p_day) AND rate>0
    ) ORDER BY rate_date DESC,priority,NLSSORT(source,'NLS_SORT=BINARY'),id FETCH FIRST 1 ROW ONLY;
    SELECT JSON_OBJECT('kind' VALUE direction_value,'from' VALUE p_from,'to' VALUE p_to,
      'rate' VALUE rate_value,'date' VALUE TO_CHAR(date_value,'YYYY-MM-DD'),'source' VALUE source_value)
      INTO p_detail FROM dual;
    RETURN rate_value;
  EXCEPTION WHEN NO_DATA_FOUND THEN p_detail:=NULL; RETURN NULL;
  END;

  FUNCTION fx_rate(p_from VARCHAR2,p_to VARCHAR2,p_day DATE,p_detail OUT VARCHAR2) RETURN NUMBER IS
    result NUMBER; first_rate NUMBER; second_rate NUMBER; first_detail VARCHAR2(4000); second_detail VARCHAR2(4000);
  BEGIN
    result:=pair_rate(p_from,p_to,p_day,p_detail);
    IF result IS NOT NULL OR p_from='BYN' OR p_to='BYN' THEN RETURN result; END IF;
    first_rate:=pair_rate(p_from,'BYN',p_day,first_detail); second_rate:=pair_rate('BYN',p_to,p_day,second_detail);
    IF first_rate IS NULL OR second_rate IS NULL THEN p_detail:=NULL; RETURN NULL; END IF;
    SELECT JSON_OBJECT('kind' VALUE 'BYN_cross','first' VALUE first_detail FORMAT JSON,
      'second' VALUE second_detail FORMAT JSON) INTO p_detail FROM dual;
    RETURN first_rate*second_rate;
  END;

  PROCEDURE snapshot_as_of(p_token VARCHAR2,p_portfolio_id RAW,p_as_of TIMESTAMP WITH TIME ZONE,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16); role_value VARCHAR2(255); base_value VARCHAR2(3); day_value DATE;
    cash_value NUMBER:=0; asset_value NUMBER:=0; flow_value NUMBER:=0; total_value NUMBER; pnl_value NUMBER; roi_value NUMBER;
    rate_value NUMBER; price_value NUMBER; price_time TIMESTAMP WITH TIME ZONE; price_source VARCHAR2(255);
    price_currency VARCHAR2(3); fx_detail VARCHAR2(4000); valuation_missing NUMBER:=0; flow_missing NUMBER:=0; n NUMBER;
    issues JSON_ARRAY_T:=JSON_ARRAY_T(); details JSON_ARRAY_T:=JSON_ARRAY_T(); item JSON_OBJECT_T;
    issues_value CLOB; details_value CLOB; missing_value NUMBER;
    PROCEDURE missing(p_kind VARCHAR2,p_id RAW,p_currency VARCHAR2,p_label VARCHAR2 DEFAULT NULL) IS
      issue JSON_OBJECT_T:=JSON_OBJECT_T();
    BEGIN
      issue.put('kind',p_kind); issue.put('resource_id',RAWTOHEX(p_id)); issue.put('currency',p_currency); issue.put('label',p_label); issues.append(issue);
    END;
    PROCEDURE detail(p_kind VARCHAR2,p_id RAW,p_amount NUMBER,p_currency VARCHAR2,p_fx VARCHAR2) IS
    BEGIN
      item:=JSON_OBJECT_T(); item.put('kind',p_kind); item.put('resource_id',RAWTOHEX(p_id));
      item.put('amount',p_amount); item.put('currency',p_currency); item.put('fx',JSON_OBJECT_T.parse(p_fx));
      details.append(item);
    END;
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    SELECT role INTO role_value FROM users WHERE id=user_value;
    IF role_value NOT IN ('PrivateInvestor','FinancialConsultant') THEN RAISE_APPLICATION_ERROR(-20720,'Investor or consultant required'); END IF;
    IF p_as_of IS NULL OR p_as_of>SYSTIMESTAMP THEN RAISE_APPLICATION_ERROR(-20721,'Nonfuture valuation timestamp required'); END IF;
    BEGIN
      SELECT base_currency INTO base_value FROM portfolios WHERE id=p_portfolio_id AND owner_user_id=user_value AND is_archived=0;
    EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20722,'Portfolio unavailable'); END;
    day_value:=TRUNC(CAST(SYS_EXTRACT_UTC(p_as_of) AS DATE));
    SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=p_portfolio_id AND trade_date<=p_as_of
      AND (type NOT IN ('Deposit','Withdrawal','Buy','Sell','FxDebit','FxCredit') OR type IS NULL);
    IF n<>0 THEN RAISE_APPLICATION_ERROR(-20721,'Unsupported transaction types in valuation history'); END IF;
    FOR r IN (SELECT currency,SUM(CASE WHEN type IN ('Deposit','Sell','FxCredit') THEN gross_amount ELSE -gross_amount END-fee_amount-tax_amount) AS balance
      FROM transactions WHERE portfolio_id=p_portfolio_id AND trade_date<=p_as_of GROUP BY currency) LOOP
      IF r.balance<>0 THEN
        rate_value:=fx_rate(r.currency,base_value,day_value,fx_detail);
        IF rate_value IS NULL THEN missing('cash_fx',NULL,r.currency); valuation_missing:=valuation_missing+1;
        ELSE cash_value:=cash_value+r.balance*rate_value; detail('cash',NULL,r.balance,r.currency,fx_detail); END IF;
      END IF;
    END LOOP;
    FOR r IN (SELECT a.instrument_id,i.ticker FROM assets a JOIN instruments i ON i.id=a.instrument_id
      WHERE a.portfolio_id=p_portfolio_id AND a.quantity>0
        AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.asset_id=a.id AND t.portfolio_id=a.portfolio_id)) LOOP
      missing('opening_position',r.instrument_id,NULL,r.ticker); valuation_missing:=valuation_missing+1;
    END LOOP;
    FOR r IN (SELECT a.id,a.instrument_id,i.ticker,SUM(CASE WHEN t.type='Buy' THEN t.quantity WHEN t.type='Sell' THEN -t.quantity ELSE 0 END) AS quantity
      FROM assets a JOIN instruments i ON i.id=a.instrument_id
      JOIN transactions t ON t.asset_id=a.id AND t.portfolio_id=a.portfolio_id
      WHERE a.portfolio_id=p_portfolio_id AND t.trade_date<=p_as_of GROUP BY a.id,a.instrument_id,i.ticker) LOOP
      IF r.quantity<0 THEN RAISE_APPLICATION_ERROR(-20721,'Negative historical position'); END IF;
      IF r.quantity>0 THEN
        BEGIN
          SELECT price,currency,price_time_utc,source INTO price_value,price_currency,price_time,price_source FROM asset_prices
            WHERE instrument_id=r.instrument_id AND price_time_utc<=p_as_of AND price>0
            ORDER BY price_time_utc DESC,NLSSORT(source,'NLS_SORT=BINARY'),id FETCH FIRST 1 ROW ONLY;
        EXCEPTION WHEN NO_DATA_FOUND THEN price_value:=NULL; END;
        IF price_value IS NULL THEN missing('price',r.instrument_id,NULL,r.ticker); valuation_missing:=valuation_missing+1;
        ELSE
          rate_value:=fx_rate(price_currency,base_value,day_value,fx_detail);
          IF rate_value IS NULL THEN missing('asset_fx',r.instrument_id,price_currency,r.ticker); valuation_missing:=valuation_missing+1;
          ELSE
            asset_value:=asset_value+r.quantity*price_value*rate_value;
            detail('asset',r.instrument_id,r.quantity*price_value,price_currency,fx_detail);
            item.put('label',r.ticker); item.put('quantity',r.quantity); item.put('price',price_value); item.put('price_source',price_source);
            item.put('price_time',TO_CHAR(SYS_EXTRACT_UTC(price_time),'YYYY-MM-DD"T"HH24:MI:SS.FF6"Z"'));
            details.put(details.get_size-1,item,TRUE);
          END IF;
        END IF;
      END IF;
    END LOOP;
    FOR r IN (SELECT id,type,gross_amount,currency,trade_date FROM transactions
      WHERE portfolio_id=p_portfolio_id AND trade_date<=p_as_of AND type IN ('Deposit','Withdrawal')) LOOP
      rate_value:=fx_rate(r.currency,base_value,TRUNC(CAST(SYS_EXTRACT_UTC(r.trade_date) AS DATE)),fx_detail);
      IF rate_value IS NULL THEN missing('external_flow_fx',r.id,r.currency); flow_missing:=flow_missing+1;
      ELSE
        flow_value:=flow_value+CASE WHEN r.type='Deposit' THEN 1 ELSE -1 END*r.gross_amount*rate_value;
        detail('external_flow',r.id,CASE WHEN r.type='Deposit' THEN 1 ELSE -1 END*r.gross_amount,r.currency,fx_detail);
      END IF;
    END LOOP;
    missing_value:=issues.get_size;
    IF valuation_missing=0 THEN total_value:=cash_value+asset_value; ELSE cash_value:=NULL; asset_value:=NULL; END IF;
    IF flow_missing=0 THEN
      pnl_value:=total_value-flow_value;
      IF flow_value>0 THEN roi_value:=100*pnl_value/flow_value; END IF;
    ELSE flow_value:=NULL; END IF;
    issues_value:=issues.to_clob; details_value:=details.to_clob;
    OPEN p_result FOR SELECT base_value AS base_currency,p_as_of AS as_of_time,total_value AS total_value,
      cash_value AS cash_value,asset_value AS asset_value,flow_value AS net_external_flows,
      pnl_value AS pnl,roi_value AS roi_percent,missing_value AS missing_count,issues_value AS issues_json,
      details_value AS valuation_json FROM dual;
  END;

  PROCEDURE instrument_risk(p_token VARCHAR2,p_instrument_id RAW,p_from_date DATE,p_to_date DATE,
    p_source VARCHAR2,p_periods_per_year NUMBER,p_risk_free_percent NUMBER,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16); daily_rf NUMBER; configured_rf NUMBER; configured_currency VARCHAR2(3);
    instrument_currency VARCHAR2(3); risk_status VARCHAR2(64);
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    IF p_from_date IS NULL OR p_to_date IS NULL OR TRUNC(p_from_date)>TRUNC(p_to_date)
      OR TRIM(p_source) IS NULL OR LENGTH(TRIM(p_source))>255 OR p_periods_per_year IS NULL
      OR p_periods_per_year NOT IN (252,365) OR p_risk_free_percent<=-100
      OR p_risk_free_percent>=POWER(10,6) THEN RAISE_APPLICATION_ERROR(-20721,'Invalid explicit risk assumptions'); END IF;
    BEGIN
      SELECT s.risk_free_rate_percent,s.risk_free_currency,i.currency
        INTO configured_rf,configured_currency,instrument_currency FROM instruments i
        LEFT JOIN user_settings s ON s.owner_user_id=user_value WHERE i.id=p_instrument_id;
    EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20701,'Instrument unavailable'); END;
    IF p_risk_free_percent IS NOT NULL AND (configured_rf IS NULL OR p_risk_free_percent<>configured_rf) THEN
      RAISE_APPLICATION_ERROR(-20721,'Risk-free rate must match saved settings');
    END IF;
    IF configured_rf IS NULL OR configured_currency IS NULL THEN risk_status:='MISSING_RISK_FREE_RATE';
    ELSIF configured_currency<>instrument_currency THEN risk_status:='RISK_FREE_CURRENCY_MISMATCH';
    ELSE daily_rf:=POWER(1+configured_rf/100,1/p_periods_per_year)-1; risk_status:='CONFIGURED'; END IF;
    OPEN p_result FOR WITH chosen AS (
      SELECT price,TRUNC(CAST(SYS_EXTRACT_UTC(price_time_utc) AS DATE)) AS price_day,
        ROW_NUMBER() OVER (PARTITION BY TRUNC(CAST(SYS_EXTRACT_UTC(price_time_utc) AS DATE)) ORDER BY price_time_utc DESC,id) AS rn
      FROM asset_prices WHERE instrument_id=p_instrument_id AND source=TRIM(p_source) AND price>0
        AND SYS_EXTRACT_UTC(price_time_utc)>=CAST(TRUNC(p_from_date) AS TIMESTAMP)
        AND SYS_EXTRACT_UTC(price_time_utc)<CAST(TRUNC(p_to_date)+1 AS TIMESTAMP)
        AND SYS_EXTRACT_UTC(price_time_utc)<CAST(TRUNC(CAST(SYS_EXTRACT_UTC(SYSTIMESTAMP) AS DATE)) AS TIMESTAMP)
    ), series AS (
      SELECT price_day,price,LAG(price) OVER (ORDER BY price_day) AS previous_price,
        price_day-LAG(price_day) OVER (ORDER BY price_day) AS gap_days,
        MAX(price) OVER (ORDER BY price_day ROWS UNBOUNDED PRECEDING) AS running_peak FROM chosen WHERE rn=1
    ), stats AS (
      SELECT COUNT(*) AS price_count,COUNT(previous_price) AS return_count,AVG(price/previous_price-1) AS average_return,
        STDDEV_SAMP(price/previous_price-1) AS sample_sigma,MAX(1-price/running_peak) AS drawdown,
        MAX(gap_days) AS max_gap,MIN(price_day) AS first_day,MAX(price_day) AS last_day FROM series
    ) SELECT price_count,return_count,first_day,last_day,TRIM(p_source) AS source,
      p_periods_per_year AS periods_per_year,configured_rf AS risk_free_rate_percent,
      CASE WHEN return_count>=2 THEN sample_sigma*SQRT(p_periods_per_year) END AS annualized_volatility,
      CASE WHEN return_count>=2 AND sample_sigma>0 AND daily_rf IS NOT NULL THEN (average_return-daily_rf)/sample_sigma*SQRT(p_periods_per_year) END AS sharpe_ratio,
      CASE WHEN return_count>=2 THEN drawdown END AS maximum_drawdown,
      max_gap AS max_calendar_gap_days,
      CASE WHEN return_count<2 THEN 'INSUFFICIENT_DATA' ELSE 'OBSERVED_DAILY_SERIES' END AS calculation_status,
      risk_status AS risk_free_status FROM stats;
  END;

  PROCEDURE portfolio_period_analytics(p_token VARCHAR2,p_portfolio_id RAW,
    p_from_date DATE,p_to_date DATE,p_result OUT CLOB) IS
    TYPE num_map_type IS TABLE OF NUMBER INDEX BY VARCHAR2(32);
    TYPE str_map_type IS TABLE OF VARCHAR2(255) INDEX BY VARCHAR2(32);
    TYPE key_list_type IS TABLE OF VARCHAR2(32) INDEX BY PLS_INTEGER;
    TYPE seen_map_type IS TABLE OF BOOLEAN INDEX BY VARCHAR2(160);
    TYPE tx_rec IS RECORD(
      kind VARCHAR2(20),
      instrument_hex VARCHAR2(32),
      ticker VARCHAR2(255),
      instrument_type VARCHAR2(64),
      currency VARCHAR2(3),
      quantity NUMBER,
      gross_amount NUMBER,
      fee_amount NUMBER,
      tax_amount NUMBER,
      trade_date TIMESTAMP WITH TIME ZONE,
      tx_day DATE
    );
    TYPE tx_list_type IS TABLE OF tx_rec INDEX BY PLS_INTEGER;
    TYPE ret_rec IS RECORD(
      obs_day DATE,
      ret_val NUMBER,
      is_weekend BOOLEAN,
      had_tx BOOLEAN
    );
    TYPE ret_list_type IS TABLE OF ret_rec INDEX BY PLS_INTEGER;

    user_value RAW(16);
    role_value VARCHAR2(255);
    base_value VARCHAR2(3);
    today_utc DATE:=TRUNC(CAST(SYS_EXTRACT_UTC(SYSTIMESTAMP) AS DATE));
    from_day DATE;
    to_day DATE:=NVL(TRUNC(p_to_date),today_utc);
    end_ts TIMESTAMP WITH TIME ZONE;
    start_ts TIMESTAMP WITH TIME ZONE;
    day_ts TIMESTAMP WITH TIME ZONE;

    txs tx_list_type;
    tx_count PLS_INTEGER:=0;
    tx_idx PLS_INTEGER:=1;

    cash_map num_map_type;
    cash_keys key_list_type;
    cash_seen seen_map_type;
    qty_map num_map_type;
    inst_keys key_list_type;
    inst_seen seen_map_type;
    inst_tickers str_map_type;
    inst_currencies str_map_type;
    inst_types str_map_type;

    issues_arr JSON_ARRAY_T:=JSON_ARRAY_T();
    series_arr JSON_ARRAY_T:=JSON_ARRAY_T();
    seen_issues seen_map_type;
    opening_missing BOOLEAN:=FALSE;
    any_day_missing BOOLEAN:=FALSE;
    flow_incomplete BOOLEAN:=FALSE;
    twr_invalid_base BOOLEAN:=FALSE;

    has_crypto_in_period BOOLEAN:=FALSE;
    has_equity_in_period BOOLEAN:=FALSE;
    day_rets ret_list_type;
    ret_count_all PLS_INTEGER:=0;

    v_start NUMBER;
    v_end NUMBER;
    v_end_cash NUMBER;
    v_end_asset NUMBER;
    start_ok BOOLEAN;
    prev_val NUMBER;
    prev_ok BOOLEAN;
    total_flows NUMBER:=0;
    twr_factor NUMBER:=1;
    twr_peak NUMBER:=1;
    active_days PLS_INTEGER:=0;
    cur_day DATE;
    cur_cash NUMBER;
    cur_asset NUMBER;
    cur_total NUMBER;
    cur_ok BOOLEAN;
    day_flow NUMBER;
    day_flow_ok BOOLEAN;
    day_had_tx BOOLEAN;
    day_base NUMBER;
    day_ret NUMBER;
    day_dd_pct NUMBER;
    pnl_val NUMBER;
    roi_val NUMBER;
    twr_val NUMBER;

    risk_obj JSON_OBJECT_T:=JSON_OBJECT_T();
    root_obj JSON_OBJECT_T:=JSON_OBJECT_T();

    PROCEDURE add_issue(p_kind VARCHAR2,p_id VARCHAR2,p_currency VARCHAR2,p_label VARCHAR2) IS
      key_value VARCHAR2(160):=p_kind||':'||NVL(p_id,'-')||':'||NVL(p_currency,'-');
      obj JSON_OBJECT_T;
    BEGIN
      IF seen_issues.EXISTS(key_value) THEN RETURN; END IF;
      seen_issues(key_value):=TRUE;
      obj:=JSON_OBJECT_T();
      obj.put('kind',p_kind);
      IF p_id IS NOT NULL THEN obj.put('resource_id',p_id); ELSE obj.put_null('resource_id'); END IF;
      IF p_currency IS NOT NULL THEN obj.put('currency',p_currency); ELSE obj.put_null('currency'); END IF;
      IF p_label IS NOT NULL THEN obj.put('label',p_label); ELSE obj.put_null('label'); END IF;
      issues_arr.append(obj);
    END;

    PROCEDURE ensure_cash(p_currency VARCHAR2) IS
    BEGIN
      IF NOT cash_seen.EXISTS(p_currency) THEN
        cash_seen(p_currency):=TRUE;
        cash_keys(cash_keys.COUNT+1):=p_currency;
        cash_map(p_currency):=0;
      END IF;
    END;

    PROCEDURE ensure_inst(p_hex VARCHAR2,p_ticker VARCHAR2,p_currency VARCHAR2,p_type VARCHAR2) IS
    BEGIN
      IF NOT inst_seen.EXISTS(p_hex) THEN
        inst_seen(p_hex):=TRUE;
        inst_keys(inst_keys.COUNT+1):=p_hex;
        qty_map(p_hex):=0;
        inst_tickers(p_hex):=p_ticker;
        inst_currencies(p_hex):=p_currency;
        inst_types(p_hex):=p_type;
      END IF;
    END;

    PROCEDURE mark_type(p_type VARCHAR2) IS
    BEGIN
      IF p_type='Cryptocurrency' THEN
        has_crypto_in_period:=TRUE;
      ELSIF p_type IN ('Stock','ETF') THEN
        has_equity_in_period:=TRUE;
      END IF;
    END;

    PROCEDURE apply_tx(p_tx tx_rec) IS
    BEGIN
      ensure_cash(p_tx.currency);
      IF p_tx.kind IN ('Deposit','Sell','FxCredit') THEN
        cash_map(p_tx.currency):=cash_map(p_tx.currency)+p_tx.gross_amount-p_tx.fee_amount-p_tx.tax_amount;
      ELSE
        cash_map(p_tx.currency):=cash_map(p_tx.currency)-p_tx.gross_amount-p_tx.fee_amount-p_tx.tax_amount;
      END IF;
      IF p_tx.kind IN ('Buy','Sell') THEN
        ensure_inst(p_tx.instrument_hex,p_tx.ticker,p_tx.currency,p_tx.instrument_type);
        IF p_tx.kind='Buy' THEN
          qty_map(p_tx.instrument_hex):=qty_map(p_tx.instrument_hex)+p_tx.quantity;
        ELSE
          qty_map(p_tx.instrument_hex):=qty_map(p_tx.instrument_hex)-p_tx.quantity;
          IF qty_map(p_tx.instrument_hex)<0 THEN
            RAISE_APPLICATION_ERROR(-20721,'Negative historical position');
          END IF;
        END IF;
      END IF;
    END;

    PROCEDURE evaluate_day(p_day DATE,p_as_of TIMESTAMP WITH TIME ZONE,
      p_cash OUT NUMBER,p_asset OUT NUMBER,p_total OUT NUMBER,p_ok OUT BOOLEAN) IS
      cash_sum NUMBER:=0;
      asset_sum NUMBER:=0;
      ok_flag BOOLEAN:=NOT opening_missing;
      curr_code VARCHAR2(3);
      inst_hex VARCHAR2(32);
      rate_val NUMBER;
      fx_detail VARCHAR2(4000);
      price_val NUMBER;
      price_curr VARCHAR2(3);
    BEGIN
      FOR i IN 1..cash_keys.COUNT LOOP
        curr_code:=cash_keys(i);
        IF cash_map(curr_code)<>0 THEN
          rate_val:=fx_rate(curr_code,base_value,p_day,fx_detail);
          IF rate_val IS NULL THEN
            add_issue('cash_fx',NULL,curr_code,NULL);
            ok_flag:=FALSE;
          ELSE
            cash_sum:=cash_sum+cash_map(curr_code)*rate_val;
          END IF;
        END IF;
      END LOOP;

      FOR i IN 1..inst_keys.COUNT LOOP
        inst_hex:=inst_keys(i);
        IF qty_map(inst_hex)>0 THEN
          BEGIN
            SELECT price,currency INTO price_val,price_curr FROM asset_prices
              WHERE instrument_id=HEXTORAW(inst_hex) AND price_time_utc<=p_as_of AND price>0
              ORDER BY price_time_utc DESC,NLSSORT(source,'NLS_SORT=BINARY'),id
              FETCH FIRST 1 ROW ONLY;
          EXCEPTION WHEN NO_DATA_FOUND THEN
            price_val:=NULL;
          END;
          IF price_val IS NULL THEN
            add_issue('price',inst_hex,inst_currencies(inst_hex),inst_tickers(inst_hex));
            ok_flag:=FALSE;
          ELSE
            rate_val:=fx_rate(price_curr,base_value,p_day,fx_detail);
            IF rate_val IS NULL THEN
              add_issue('asset_fx',inst_hex,price_curr,inst_tickers(inst_hex));
              ok_flag:=FALSE;
            ELSE
              asset_sum:=asset_sum+qty_map(inst_hex)*price_val*rate_val;
            END IF;
          END IF;
        END IF;
      END LOOP;

      p_ok:=ok_flag;
      IF ok_flag THEN
        p_cash:=cash_sum;
        p_asset:=asset_sum;
        p_total:=cash_sum+asset_sum;
      ELSE
        p_cash:=NULL;
        p_asset:=NULL;
        p_total:=NULL;
      END IF;
    END;

    PROCEDURE put_nullable_number(p_obj IN OUT JSON_OBJECT_T,p_key VARCHAR2,p_val NUMBER) IS
    BEGIN
      IF p_val IS NOT NULL THEN p_obj.put(p_key,p_val); ELSE p_obj.put_null(p_key); END IF;
    END;

    PROCEDURE put_nullable_str(p_obj IN OUT JSON_OBJECT_T,p_key VARCHAR2,p_val VARCHAR2) IS
    BEGIN
      IF p_val IS NOT NULL THEN p_obj.put(p_key,p_val); ELSE p_obj.put_null(p_key); END IF;
    END;
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    SELECT role INTO role_value FROM users WHERE id=user_value;
    IF role_value NOT IN ('PrivateInvestor','FinancialConsultant') THEN
      RAISE_APPLICATION_ERROR(-20720,'Investor or consultant required');
    END IF;
    BEGIN
      SELECT base_currency INTO base_value FROM portfolios
        WHERE id=p_portfolio_id AND owner_user_id=user_value AND is_archived=0;
    EXCEPTION WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20722,'Portfolio unavailable');
    END;
    IF to_day>today_utc THEN
      RAISE_APPLICATION_ERROR(-20721,'Nonfuture valuation period required');
    END IF;

    IF p_from_date IS NULL THEN
      SELECT MIN(TRUNC(CAST(SYS_EXTRACT_UTC(trade_date) AS DATE))) INTO from_day
        FROM transactions
        WHERE portfolio_id=p_portfolio_id
          AND TRUNC(CAST(SYS_EXTRACT_UTC(trade_date) AS DATE))<=to_day;
      IF from_day IS NULL THEN from_day:=to_day; END IF;
    ELSE
      from_day:=TRUNC(p_from_date);
    END IF;
    IF from_day>to_day OR to_day-from_day>3660 THEN
      RAISE_APPLICATION_ERROR(-20721,'Invalid valuation period range');
    END IF;

    IF to_day=today_utc THEN
      end_ts:=SYSTIMESTAMP;
    ELSE
      end_ts:=FROM_TZ(CAST(to_day+1 AS TIMESTAMP)-INTERVAL '0.000001' SECOND,'UTC');
    END IF;

    DECLARE
      bad_count NUMBER;
    BEGIN
      SELECT COUNT(*) INTO bad_count FROM transactions
        WHERE portfolio_id=p_portfolio_id AND trade_date<=end_ts
          AND (type NOT IN ('Deposit','Withdrawal','Buy','Sell','FxDebit','FxCredit') OR type IS NULL);
      IF bad_count<>0 THEN
        RAISE_APPLICATION_ERROR(-20721,'Unsupported transaction types in valuation history');
      END IF;
    END;

    FOR r IN (
      SELECT RAWTOHEX(a.instrument_id) AS inst_hex,i.ticker,i.type AS inst_type
      FROM assets a JOIN instruments i ON i.id=a.instrument_id
      WHERE a.portfolio_id=p_portfolio_id AND a.quantity>0
        AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.asset_id=a.id AND t.portfolio_id=a.portfolio_id)
    ) LOOP
      add_issue('opening_position',r.inst_hex,NULL,r.ticker);
      mark_type(r.inst_type);
      opening_missing:=TRUE;
    END LOOP;

    FOR r IN (
      SELECT t.type,RAWTOHEX(a.instrument_id) AS inst_hex,i.ticker,i.type AS inst_type,t.currency,
        t.quantity,t.gross_amount,t.fee_amount,t.tax_amount,t.trade_date,
        TRUNC(CAST(SYS_EXTRACT_UTC(t.trade_date) AS DATE)) AS tx_day
      FROM transactions t
      LEFT JOIN assets a ON a.id=t.asset_id
      LEFT JOIN instruments i ON i.id=a.instrument_id
      WHERE t.portfolio_id=p_portfolio_id AND t.trade_date<=end_ts
      ORDER BY t.trade_date,t.operation_order,t.id
    ) LOOP
      tx_count:=tx_count+1;
      txs(tx_count).kind:=r.type;
      txs(tx_count).instrument_hex:=r.inst_hex;
      txs(tx_count).ticker:=r.ticker;
      txs(tx_count).instrument_type:=r.inst_type;
      txs(tx_count).currency:=r.currency;
      txs(tx_count).quantity:=r.quantity;
      txs(tx_count).gross_amount:=r.gross_amount;
      txs(tx_count).fee_amount:=r.fee_amount;
      txs(tx_count).tax_amount:=r.tax_amount;
      txs(tx_count).trade_date:=r.trade_date;
      txs(tx_count).tx_day:=r.tx_day;
    END LOOP;

    WHILE tx_idx<=tx_count AND txs(tx_idx).tx_day<from_day LOOP
      apply_tx(txs(tx_idx));
      tx_idx:=tx_idx+1;
    END LOOP;

    FOR i IN 1..inst_keys.COUNT LOOP
      IF qty_map(inst_keys(i))>0 THEN
        mark_type(inst_types(inst_keys(i)));
      END IF;
    END LOOP;

    start_ts:=FROM_TZ(CAST(from_day AS TIMESTAMP)-INTERVAL '0.000001' SECOND,'UTC');
    IF tx_idx=1 AND NOT opening_missing THEN
      v_start:=0; start_ok:=TRUE;
    ELSE
      DECLARE dummy_c NUMBER; dummy_a NUMBER;
      BEGIN
        evaluate_day(from_day-1,start_ts,dummy_c,dummy_a,v_start,start_ok);
      END;
    END IF;
    prev_val:=v_start;
    prev_ok:=start_ok;
    IF NOT start_ok THEN any_day_missing:=TRUE; END IF;

    cur_day:=from_day;
    WHILE cur_day<=to_day LOOP
      IF cur_day=today_utc THEN
        day_ts:=end_ts;
      ELSE
        day_ts:=FROM_TZ(CAST(cur_day+1 AS TIMESTAMP)-INTERVAL '0.000001' SECOND,'UTC');
      END IF;

      DECLARE
        flow_by_curr num_map_type;
        flow_keys key_list_type;
        flow_seen seen_map_type;
        fx_detail VARCHAR2(4000);
        rate_val NUMBER;
        curr_code VARCHAR2(3);
        day_obj JSON_OBJECT_T:=JSON_OBJECT_T();
      BEGIN
        day_flow:=0;
        day_flow_ok:=TRUE;
        day_had_tx:=FALSE;
        WHILE tx_idx<=tx_count AND txs(tx_idx).tx_day=cur_day LOOP
          day_had_tx:=TRUE;
          apply_tx(txs(tx_idx));
          IF txs(tx_idx).kind IN ('Buy','Sell') THEN
            mark_type(txs(tx_idx).instrument_type);
          END IF;
          IF txs(tx_idx).kind IN ('Deposit','Withdrawal') THEN
            curr_code:=txs(tx_idx).currency;
            IF NOT flow_seen.EXISTS(curr_code) THEN
              flow_seen(curr_code):=TRUE;
              flow_keys(flow_keys.COUNT+1):=curr_code;
              flow_by_curr(curr_code):=0;
            END IF;
            flow_by_curr(curr_code):=flow_by_curr(curr_code)+
              CASE WHEN txs(tx_idx).kind='Deposit' THEN 1 ELSE -1 END*txs(tx_idx).gross_amount;
          END IF;
          tx_idx:=tx_idx+1;
        END LOOP;

        FOR i IN 1..inst_keys.COUNT LOOP
          IF qty_map(inst_keys(i))>0 THEN
            mark_type(inst_types(inst_keys(i)));
          END IF;
        END LOOP;

        FOR i IN 1..flow_keys.COUNT LOOP
          curr_code:=flow_keys(i);
          IF flow_by_curr(curr_code)<>0 THEN
            rate_val:=fx_rate(curr_code,base_value,cur_day,fx_detail);
            IF rate_val IS NULL THEN
              add_issue('external_flow_fx',NULL,curr_code,TO_CHAR(cur_day,'YYYY-MM-DD'));
              day_flow_ok:=FALSE;
              flow_incomplete:=TRUE;
            ELSE
              day_flow:=day_flow+flow_by_curr(curr_code)*rate_val;
            END IF;
          END IF;
        END LOOP;
        IF day_flow_ok THEN total_flows:=total_flows+day_flow; END IF;

        evaluate_day(cur_day,day_ts,cur_cash,cur_asset,cur_total,cur_ok);
        IF NOT cur_ok THEN any_day_missing:=TRUE; END IF;

        day_ret:=NULL;
        day_dd_pct:=NULL;
        IF prev_ok AND cur_ok AND day_flow_ok AND NOT opening_missing THEN
          day_base:=prev_val+day_flow;
          IF day_base>0 THEN
            day_ret:=cur_total/day_base-1;
            twr_factor:=twr_factor*(1+day_ret);
            IF twr_factor>twr_peak THEN twr_peak:=twr_factor; END IF;
            active_days:=active_days+1;

            ret_count_all:=ret_count_all+1;
            day_rets(ret_count_all).obs_day:=cur_day;
            day_rets(ret_count_all).ret_val:=day_ret;
            day_rets(ret_count_all).is_weekend:=TO_CHAR(cur_day,'DY','NLS_DATE_LANGUAGE=ENGLISH') IN ('SAT','SUN');
            day_rets(ret_count_all).had_tx:=day_had_tx;

            IF twr_peak>0 THEN
              day_dd_pct:=GREATEST(0,(1-twr_factor/twr_peak)*100);
            END IF;
          ELSIF day_base=0 AND cur_total=0 THEN
            day_ret:=NULL;
          ELSE
            twr_invalid_base:=TRUE;
            add_issue('twr_nonpositive_base',NULL,base_value,TO_CHAR(cur_day,'YYYY-MM-DD'));
          END IF;
        END IF;

        day_obj.put('date',TO_CHAR(cur_day,'YYYY-MM-DD'));
        put_nullable_number(day_obj,'total_value',cur_total);
        put_nullable_number(day_obj,'cash_value',cur_cash);
        put_nullable_number(day_obj,'asset_value',cur_asset);
        put_nullable_number(day_obj,'external_flow',CASE WHEN day_flow_ok THEN day_flow ELSE NULL END);
        put_nullable_number(day_obj,'daily_return_percent',CASE WHEN day_ret IS NOT NULL THEN day_ret*100 ELSE NULL END);
        put_nullable_number(day_obj,'drawdown_percent',day_dd_pct);
        day_obj.put('complete',cur_ok AND day_flow_ok);
        series_arr.append(day_obj);

        v_end_cash:=cur_cash;
        v_end_asset:=cur_asset;
        v_end:=cur_total;
        prev_val:=cur_total;
        prev_ok:=cur_ok;
      END;
      cur_day:=cur_day+1;
    END LOOP;

    IF NOT any_day_missing AND NOT opening_missing AND NOT flow_incomplete AND v_start IS NOT NULL AND v_end IS NOT NULL THEN
      pnl_val:=v_end-v_start-total_flows;
      IF v_start+total_flows>0 THEN
        roi_val:=100*pnl_val/(v_start+total_flows);
      END IF;
    END IF;

    IF NOT any_day_missing AND NOT opening_missing AND NOT flow_incomplete AND NOT twr_invalid_base AND active_days>0 THEN
      twr_val:=(twr_factor-1)*100;
    END IF;

    -- портфельные риск-метрики (волатильность, шарп, mdd) строго по выбранному календарю и сохранённой rf-ставке
    DECLARE
      calendar_mode VARCHAR2(32);
      periods_per_year NUMBER;
      rf_rate NUMBER:=NULL;
      rf_curr VARCHAR2(3):=NULL;
      rf_status VARCHAR2(32);
      risk_calc_status VARCHAR2(32);
      sel_rets ret_list_type;
      sel_count PLS_INTEGER:=0;
      sum_ret NUMBER:=0;
      mean_ret NUMBER;
      sum_sq NUMBER:=0;
      sample_sigma NUMBER:=NULL;
      daily_rf NUMBER:=NULL;
      vol_annual_pct NUMBER:=NULL;
      sharpe_val NUMBER:=NULL;
      mdd_pct NUMBER:=NULL;
      mdd_peak_day DATE:=NULL;
      mdd_trough_day DATE:=NULL;
      w_val NUMBER:=1;
      run_peak_w NUMBER:=1;
      run_peak_day DATE;
      cur_dd NUMBER;
    BEGIN
      IF has_crypto_in_period AND has_equity_in_period THEN
        calendar_mode:='MIXED_365'; periods_per_year:=365;
      ELSIF has_crypto_in_period THEN
        calendar_mode:='CRYPTO_365'; periods_per_year:=365;
      ELSIF has_equity_in_period THEN
        calendar_mode:='TRADING_252'; periods_per_year:=252;
      ELSE
        calendar_mode:='CALENDAR_365'; periods_per_year:=365;
      END IF;

      BEGIN
        SELECT risk_free_rate_percent,risk_free_currency INTO rf_rate,rf_curr
          FROM user_settings WHERE owner_user_id=user_value;
      EXCEPTION WHEN NO_DATA_FOUND THEN
        rf_rate:=NULL; rf_curr:=NULL;
      END;

      IF rf_rate IS NULL OR rf_curr IS NULL THEN
        rf_status:='MISSING_RISK_FREE_RATE';
      ELSIF rf_curr<>base_value THEN
        rf_status:='RISK_FREE_CURRENCY_MISMATCH';
      ELSE
        rf_status:='CONFIGURED';
      END IF;

      FOR i IN 1..ret_count_all LOOP
        IF calendar_mode='TRADING_252' THEN
          IF NOT (day_rets(i).is_weekend AND NOT day_rets(i).had_tx AND ABS(day_rets(i).ret_val)<1e-12) THEN
            sel_count:=sel_count+1;
            sel_rets(sel_count):=day_rets(i);
          END IF;
        ELSE
          sel_count:=sel_count+1;
          sel_rets(sel_count):=day_rets(i);
        END IF;
      END LOOP;

      IF any_day_missing OR opening_missing OR flow_incomplete OR twr_invalid_base THEN
        risk_calc_status:='INCOMPLETE_VALUATION_DATA';
      ELSIF sel_count<2 THEN
        risk_calc_status:='INSUFFICIENT_DATA';
      ELSE
        FOR i IN 1..sel_count LOOP
          sum_ret:=sum_ret+sel_rets(i).ret_val;
        END LOOP;
        mean_ret:=sum_ret/sel_count;

        FOR i IN 1..sel_count LOOP
          sum_sq:=sum_sq+POWER(sel_rets(i).ret_val-mean_ret,2);
        END LOOP;
        sample_sigma:=SQRT(sum_sq/(sel_count-1));

        mdd_pct:=0;
        run_peak_day:=sel_rets(1).obs_day-1;
        FOR i IN 1..sel_count LOOP
          w_val:=w_val*(1+sel_rets(i).ret_val);
          IF w_val>run_peak_w THEN
            run_peak_w:=w_val;
            run_peak_day:=sel_rets(i).obs_day;
          END IF;
          IF run_peak_w>0 THEN
            cur_dd:=(1-w_val/run_peak_w)*100;
            IF cur_dd>mdd_pct THEN
              mdd_pct:=cur_dd;
              mdd_peak_day:=run_peak_day;
              mdd_trough_day:=sel_rets(i).obs_day;
            END IF;
          END IF;
        END LOOP;

        vol_annual_pct:=sample_sigma*SQRT(periods_per_year)*100;
        IF ABS(sample_sigma)<1e-12 THEN
          risk_calc_status:='ZERO_VOLATILITY';
          vol_annual_pct:=0;
          sharpe_val:=NULL;
        ELSE
          risk_calc_status:='OBSERVED_PORTFOLIO_SERIES';
          IF rf_status='CONFIGURED' THEN
            daily_rf:=POWER(1+rf_rate/100,1/periods_per_year)-1;
            sharpe_val:=(mean_ret-daily_rf)/sample_sigma*SQRT(periods_per_year);
          END IF;
        END IF;
      END IF;

      risk_obj.put('calculation_status',risk_calc_status);
      risk_obj.put('calendar_mode',calendar_mode);
      risk_obj.put('periods_per_year',periods_per_year);
      risk_obj.put('return_count',sel_count);
      risk_obj.put('risk_free_status',rf_status);
      put_nullable_number(risk_obj,'risk_free_rate_percent',rf_rate);
      put_nullable_str(risk_obj,'risk_free_currency',rf_curr);
      put_nullable_number(risk_obj,'volatility_annual_percent',vol_annual_pct);
      put_nullable_number(risk_obj,'sharpe_ratio',sharpe_val);
      put_nullable_number(risk_obj,'max_drawdown_percent',mdd_pct);
      put_nullable_str(risk_obj,'mdd_peak_date',CASE WHEN mdd_peak_day IS NOT NULL THEN TO_CHAR(mdd_peak_day,'YYYY-MM-DD') ELSE NULL END);
      put_nullable_str(risk_obj,'mdd_trough_date',CASE WHEN mdd_trough_day IS NOT NULL THEN TO_CHAR(mdd_trough_day,'YYYY-MM-DD') ELSE NULL END);
    END;

    root_obj.put('base_currency',base_value);
    root_obj.put('from_date',TO_CHAR(from_day,'YYYY-MM-DD'));
    root_obj.put('to_date',TO_CHAR(to_day,'YYYY-MM-DD'));
    put_nullable_number(root_obj,'start_value',v_start);
    put_nullable_number(root_obj,'end_value',v_end);
    put_nullable_number(root_obj,'end_cash_value',v_end_cash);
    put_nullable_number(root_obj,'end_asset_value',v_end_asset);
    put_nullable_number(root_obj,'net_external_flows',CASE WHEN NOT flow_incomplete THEN total_flows ELSE NULL END);
    put_nullable_number(root_obj,'pnl',pnl_val);
    put_nullable_number(root_obj,'roi_percent',roi_val);
    put_nullable_number(root_obj,'twr_percent',twr_val);
    root_obj.put('active_days',active_days);
    root_obj.put('missing_count',issues_arr.get_size);
    root_obj.put('issues',issues_arr);
    root_obj.put('series',series_arr);
    root_obj.put('risk',risk_obj);
    p_result:=root_obj.to_clob;
  END;

  PROCEDURE instrument_vwap(p_token VARCHAR2,p_instrument_id RAW,p_from_date DATE,p_to_date DATE,
    p_source VARCHAR2 DEFAULT NULL,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
    ticker_val instruments.ticker%TYPE;
    curr_val instruments.currency%TYPE;
    from_day DATE;
    to_day DATE;
    eff_source VARCHAR2(255):=TRIM(p_source);
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    IF p_instrument_id IS NULL OR p_from_date IS NULL OR p_to_date IS NULL
      OR TRUNC(p_from_date)>TRUNC(p_to_date) OR TRUNC(p_to_date)-TRUNC(p_from_date)>3660
      OR (eff_source IS NOT NULL AND LENGTH(eff_source)>255) THEN
      RAISE_APPLICATION_ERROR(-20721,'Invalid VWAP interval or source');
    END IF;
    from_day:=TRUNC(p_from_date);
    to_day:=TRUNC(p_to_date);

    BEGIN
      SELECT ticker,currency INTO ticker_val,curr_val FROM instruments WHERE id=p_instrument_id;
    EXCEPTION WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20701,'Instrument unavailable');
    END;

    IF eff_source IS NULL THEN
      BEGIN
        SELECT source INTO eff_source FROM (
          SELECT source,
            SUM(CASE WHEN volume IS NOT NULL AND volume>0 THEN 1 ELSE 0 END) AS vol_cnt,
            COUNT(*) AS bar_cnt
          FROM asset_prices
          WHERE instrument_id=p_instrument_id AND price>0
            AND SYS_EXTRACT_UTC(price_time_utc)>=CAST(from_day AS TIMESTAMP)
            AND SYS_EXTRACT_UTC(price_time_utc)<CAST(to_day+1 AS TIMESTAMP)
          GROUP BY source
          ORDER BY vol_cnt DESC,bar_cnt DESC,NLSSORT(source,'NLS_SORT=BINARY')
        ) FETCH FIRST 1 ROW ONLY;
      EXCEPTION WHEN NO_DATA_FOUND THEN
        eff_source:=NULL;
      END;
    END IF;

    OPEN p_result FOR
      WITH bars AS (
        SELECT price,volume,high_price,low_price,price_time_utc,id,
          CASE WHEN high_price IS NOT NULL AND low_price IS NOT NULL
            THEN (high_price+low_price+price)/3 ELSE price END AS typical_price
        FROM asset_prices
        WHERE instrument_id=p_instrument_id
          AND eff_source IS NOT NULL AND source=eff_source
          AND price>0
          AND SYS_EXTRACT_UTC(price_time_utc)>=CAST(from_day AS TIMESTAMP)
          AND SYS_EXTRACT_UTC(price_time_utc)<CAST(to_day+1 AS TIMESTAMP)
      ),
      agg AS (
        SELECT COUNT(*) AS total_bars,
          SUM(CASE WHEN volume IS NOT NULL AND volume>0 THEN 1 ELSE 0 END) AS volume_bars,
          SUM(CASE WHEN volume IS NULL OR volume<=0 THEN 1 ELSE 0 END) AS missing_volume_bars,
          NVL(SUM(CASE WHEN volume IS NOT NULL AND volume>0 THEN volume ELSE 0 END),0) AS total_volume,
          SUM(CASE WHEN volume IS NOT NULL AND volume>0 THEN typical_price*volume ELSE 0 END) AS pv_sum,
          SUM(CASE WHEN volume IS NOT NULL AND volume>0 AND high_price IS NOT NULL AND low_price IS NOT NULL THEN 1 ELSE 0 END) AS hlc_bars,
          SUM(CASE WHEN volume IS NOT NULL AND volume>0 AND (high_price IS NULL OR low_price IS NULL) THEN 1 ELSE 0 END) AS close_only_bars
        FROM bars
      ),
      latest AS (
        SELECT price AS latest_price FROM bars ORDER BY price_time_utc DESC,id FETCH FIRST 1 ROW ONLY
      )
      SELECT RAWTOHEX(p_instrument_id) AS instrument_id,
        ticker_val AS ticker,
        curr_val AS currency,
        eff_source AS source,
        from_day AS from_date,
        to_day AS to_date,
        agg.total_bars,
        NVL(agg.volume_bars,0) AS volume_bars,
        NVL(agg.missing_volume_bars,0) AS missing_volume_bars,
        CASE WHEN NVL(agg.volume_bars,0)>0 THEN agg.total_volume END AS total_volume,
        CASE WHEN NVL(agg.volume_bars,0)>0 AND agg.total_volume>0 THEN agg.pv_sum/agg.total_volume END AS vwap,
        latest.latest_price,
        CASE WHEN NVL(agg.volume_bars,0)>0 AND agg.total_volume>0 AND latest.latest_price IS NOT NULL
          THEN (latest.latest_price/(agg.pv_sum/agg.total_volume)-1)*100 END AS price_vs_vwap_percent,
        CASE WHEN NVL(agg.volume_bars,0)=0 THEN NULL
             WHEN agg.hlc_bars>0 AND agg.close_only_bars>0 THEN 'MIXED'
             WHEN agg.hlc_bars>0 THEN 'TYPICAL_HLC3'
             ELSE 'CLOSE_PRICE' END AS price_basis,
        CASE WHEN agg.total_bars=0 THEN 'NO_PRICE_DATA'
             WHEN NVL(agg.volume_bars,0)=0 THEN 'MISSING_VOLUME'
             WHEN NVL(agg.missing_volume_bars,0)>0 THEN 'PARTIAL_VOLUME'
             ELSE 'COMPLETE' END AS calculation_status
      FROM agg LEFT JOIN latest ON 1=1;
  END;
END pkg_analytics;
/

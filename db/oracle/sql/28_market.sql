WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
CREATE OR REPLACE PACKAGE pkg_market AUTHID DEFINER AS
  PROCEDURE save_instrument(p_token VARCHAR2,p_id IN OUT RAW,p_ticker VARCHAR2,p_name VARCHAR2,
    p_type VARCHAR2,p_currency VARCHAR2,p_exchange VARCHAR2,p_isin VARCHAR2);
  PROCEDURE ensure_catalog_instrument(p_token VARCHAR2,p_ticker VARCHAR2,p_name VARCHAR2,p_type VARCHAR2,
    p_currency VARCHAR2,p_exchange VARCHAR2,p_isin VARCHAR2,p_source VARCHAR2,
    p_id OUT RAW,p_created OUT NUMBER);
  PROCEDURE put_price(p_token VARCHAR2,p_instrument_id RAW,p_price_time TIMESTAMP WITH TIME ZONE,
    p_price NUMBER,p_currency VARCHAR2,p_source VARCHAR2,
    p_bar_open_time TIMESTAMP WITH TIME ZONE DEFAULT NULL,p_volume NUMBER DEFAULT NULL,
    p_open_price NUMBER DEFAULT NULL,p_high_price NUMBER DEFAULT NULL,p_low_price NUMBER DEFAULT NULL);
  PROCEDURE upsert_provider_price(p_token VARCHAR2,p_instrument_id RAW,p_price_time TIMESTAMP WITH TIME ZONE,
    p_price NUMBER,p_currency VARCHAR2,p_source VARCHAR2,
    p_bar_open_time TIMESTAMP WITH TIME ZONE DEFAULT NULL,p_volume NUMBER DEFAULT NULL,
    p_open_price NUMBER DEFAULT NULL,p_high_price NUMBER DEFAULT NULL,p_low_price NUMBER DEFAULT NULL);
  PROCEDURE put_exchange_rate(p_token VARCHAR2,p_rate_date DATE,p_from_currency VARCHAR2,
    p_to_currency VARCHAR2,p_rate NUMBER,p_source VARCHAR2);
  PROCEDURE upsert_provider_exchange_rate(p_token VARCHAR2,p_rate_date DATE,p_from_currency VARCHAR2,
    p_to_currency VARCHAR2,p_rate NUMBER,p_source VARCHAR2);
  PROCEDURE get_price_history(p_token VARCHAR2,p_instrument_id RAW,p_from_time TIMESTAMP WITH TIME ZONE,
    p_to_time TIMESTAMP WITH TIME ZONE,p_result OUT SYS_REFCURSOR,p_include_bar_metadata NUMBER DEFAULT 0);
  PROCEDURE search_instruments(p_token VARCHAR2,p_query VARCHAR2 DEFAULT NULL,p_type VARCHAR2 DEFAULT NULL,
    p_currency VARCHAR2 DEFAULT NULL,p_offset NUMBER DEFAULT 0,p_limit NUMBER DEFAULT 50,
    p_total_count OUT NUMBER,p_result OUT SYS_REFCURSOR);
  PROCEDURE get_instrument_by_id(p_token VARCHAR2,p_instrument_id RAW,p_result OUT SYS_REFCURSOR);
END pkg_market;
/
CREATE OR REPLACE PACKAGE BODY pkg_market AS
  PROCEDURE audit_event(p_user RAW,p_action VARCHAR2,p_id RAW,p_source VARCHAR2) IS
  BEGIN
    INSERT INTO audit_log(user_id,action,timestamp,metadata_json)
      VALUES(p_user,p_action,SYSTIMESTAMP,JSON_OBJECT('instrument_id' VALUE RAWTOHEX(p_id),'source' VALUE p_source RETURNING CLOB));
  END;

  PROCEDURE currency_exists(p_currency VARCHAR2) IS n NUMBER;
  BEGIN
    SELECT COUNT(*) INTO n FROM currencies WHERE code=p_currency;
    IF n<>1 THEN RAISE_APPLICATION_ERROR(-20700,'Unknown currency'); END IF;
  END;

  PROCEDURE positive_number(p_value NUMBER) IS
  BEGIN
    IF p_value IS NULL OR ROUND(p_value,10)<=0 OR ROUND(p_value,10)>=POWER(10,18) THEN
      RAISE_APPLICATION_ERROR(-20700,'Value must be positive and fit NUMBER(28,10)');
    END IF;
  END;

  PROCEDURE save_instrument(p_token VARCHAR2,p_id IN OUT RAW,p_ticker VARCHAR2,p_name VARCHAR2,
    p_type VARCHAR2,p_currency VARCHAR2,p_exchange VARCHAR2,p_isin VARCHAR2) IS
    user_value RAW(16); old_id RAW(16):=p_id; currency_value VARCHAR2(3); previous_currency VARCHAR2(3);
  BEGIN
    SAVEPOINT market_api; user_value:=pkg_auth.require_admin(p_token);
    IF TRIM(p_ticker) IS NULL OR LENGTH(TRIM(p_ticker))>255 OR TRIM(p_name) IS NULL OR LENGTH(TRIM(p_name))>255
      OR p_type IS NULL OR p_type NOT IN ('Stock','ETF','Cryptocurrency') OR LENGTH(TRIM(p_currency))<>3
      OR TRIM(p_currency) IS NULL OR LENGTH(p_exchange)>255 OR LENGTH(p_isin)>255 THEN
      RAISE_APPLICATION_ERROR(-20700,'Invalid instrument parameters');
    END IF;
    currency_value:=UPPER(TRIM(p_currency)); currency_exists(currency_value);
    IF p_id IS NULL THEN
      p_id:=SYS_GUID();
      INSERT INTO instruments(id,ticker,name,type,currency,exchange,isin)
        VALUES(p_id,UPPER(TRIM(p_ticker)),TRIM(p_name),p_type,currency_value,TRIM(p_exchange),TRIM(p_isin));
    ELSE
      SELECT currency INTO previous_currency FROM instruments WHERE id=p_id FOR UPDATE;
      IF previous_currency<>currency_value THEN RAISE_APPLICATION_ERROR(-20700,'Existing instrument currency is immutable'); END IF;
      UPDATE instruments SET ticker=UPPER(TRIM(p_ticker)),name=TRIM(p_name),type=p_type,
        exchange=TRIM(p_exchange),isin=TRIM(p_isin) WHERE id=p_id;
    END IF;
    audit_event(user_value,'InstrumentSaved',p_id,NULL);
  EXCEPTION
    WHEN NO_DATA_FOUND THEN ROLLBACK TO market_api; p_id:=old_id; RAISE_APPLICATION_ERROR(-20701,'Instrument unavailable');
    WHEN OTHERS THEN ROLLBACK TO market_api; p_id:=old_id; RAISE;
  END;

  PROCEDURE ensure_catalog_instrument(p_token VARCHAR2,p_ticker VARCHAR2,p_name VARCHAR2,p_type VARCHAR2,
    p_currency VARCHAR2,p_exchange VARCHAR2,p_isin VARCHAR2,p_source VARCHAR2,
    p_id OUT RAW,p_created OUT NUMBER) IS
    user_value RAW(16);
    ticker_value VARCHAR2(255);
    name_value VARCHAR2(255);
    currency_value VARCHAR2(3);
    exchange_value VARCHAR2(255);
    isin_value VARCHAR2(255);
    source_value VARCHAR2(64);
    lock_currency VARCHAR2(3);
  BEGIN
    SAVEPOINT market_api;
    p_id:=NULL; p_created:=0;
    user_value:=pkg_auth.require_user(p_token);
    IF TRIM(p_ticker) IS NULL OR LENGTH(TRIM(p_ticker))>255
      OR TRIM(p_name) IS NULL OR LENGTH(TRIM(p_name))>255
      OR p_type IS NULL OR p_type NOT IN ('Stock','ETF','Cryptocurrency')
      OR TRIM(p_currency) IS NULL OR LENGTH(TRIM(p_currency))<>3
      OR LENGTH(TRIM(p_exchange))>255 OR LENGTH(TRIM(p_isin))>255
      OR TRIM(p_source) IS NULL OR TRIM(p_source) NOT IN ('Alpaca','Binance','Manual') THEN
      RAISE_APPLICATION_ERROR(-20700,'Invalid catalog instrument parameters');
    END IF;

    ticker_value:=UPPER(TRIM(p_ticker));
    name_value:=TRIM(p_name);
    currency_value:=UPPER(TRIM(p_currency));
    exchange_value:=TRIM(p_exchange);
    isin_value:=TRIM(p_isin);
    source_value:=TRIM(p_source);

    BEGIN
      SELECT code INTO lock_currency FROM currencies WHERE code=currency_value FOR UPDATE;
    EXCEPTION WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20700,'Unknown currency');
    END;

    BEGIN
      SELECT id INTO p_id FROM instruments
        WHERE UPPER(ticker)=ticker_value AND currency=currency_value
        ORDER BY created_at,id FETCH FIRST 1 ROW ONLY;
      p_created:=0;
      RETURN;
    EXCEPTION WHEN NO_DATA_FOUND THEN
      p_id:=SYS_GUID();
      INSERT INTO instruments(id,ticker,name,type,currency,exchange,isin)
        VALUES(p_id,ticker_value,name_value,p_type,currency_value,exchange_value,isin_value);
      p_created:=1;
      INSERT INTO audit_log(user_id,action,timestamp,metadata_json)
        VALUES(user_value,'InstrumentRegisteredFromApi',SYSTIMESTAMP,
          JSON_OBJECT('instrument_id' VALUE RAWTOHEX(p_id),'ticker' VALUE ticker_value,
            'type' VALUE p_type,'currency' VALUE currency_value,'source' VALUE source_value RETURNING CLOB));
    END;
  EXCEPTION WHEN OTHERS THEN
    ROLLBACK TO market_api;
    p_id:=NULL; p_created:=0;
    RAISE;
  END;

  PROCEDURE save_price_internal(p_user RAW,p_instrument_id RAW,p_price_time TIMESTAMP WITH TIME ZONE,
    p_price NUMBER,p_currency VARCHAR2,p_source VARCHAR2,p_audit_action VARCHAR2,
    p_bar_open_time TIMESTAMP WITH TIME ZONE DEFAULT NULL,p_volume NUMBER DEFAULT NULL,
    p_open_price NUMBER DEFAULT NULL,p_high_price NUMBER DEFAULT NULL,p_low_price NUMBER DEFAULT NULL) IS
    currency_value VARCHAR2(3); source_value VARCHAR2(255);
    latest_price NUMBER; latest_time TIMESTAMP WITH TIME ZONE; latest_source VARCHAR2(255);
  BEGIN
    positive_number(p_price);
    IF p_price_time IS NULL OR p_price_time>SYSTIMESTAMP OR TRIM(p_source) IS NULL OR LENGTH(TRIM(p_source))>255 THEN
      RAISE_APPLICATION_ERROR(-20700,'Nonfuture quote time and source required');
    END IF;
    IF (p_bar_open_time IS NOT NULL AND p_bar_open_time>=p_price_time)
      OR (p_volume IS NOT NULL AND (p_bar_open_time IS NULL OR p_volume<0 OR ROUND(p_volume,10)>=POWER(10,18))) THEN
      RAISE_APPLICATION_ERROR(-20700,'Invalid bar open time or volume');
    END IF;
    IF p_open_price IS NOT NULL OR p_high_price IS NOT NULL OR p_low_price IS NOT NULL THEN
      positive_number(p_open_price); positive_number(p_high_price); positive_number(p_low_price);
      IF p_bar_open_time IS NULL OR p_open_price NOT BETWEEN p_low_price AND p_high_price
        OR p_price NOT BETWEEN p_low_price AND p_high_price THEN
        RAISE_APPLICATION_ERROR(-20700,'Invalid OHLC prices');
      END IF;
    END IF;
    SELECT currency INTO currency_value FROM instruments WHERE id=p_instrument_id FOR UPDATE;
    IF p_currency IS NULL OR UPPER(TRIM(p_currency))<>currency_value THEN RAISE_APPLICATION_ERROR(-20700,'Quote currency differs from instrument'); END IF;
    source_value:=TRIM(p_source);
    UPDATE asset_prices SET price=p_price,currency=currency_value,
      bar_open_time_utc=COALESCE(p_bar_open_time,bar_open_time_utc),volume=COALESCE(p_volume,volume),
      open_price=COALESCE(p_open_price,open_price),high_price=COALESCE(p_high_price,high_price),
      low_price=COALESCE(p_low_price,low_price)
      WHERE instrument_id=p_instrument_id AND SYS_EXTRACT_UTC(price_time_utc)=SYS_EXTRACT_UTC(p_price_time) AND source=source_value;
    IF SQL%ROWCOUNT=0 THEN
      INSERT INTO asset_prices(instrument_id,price_time_utc,price,currency,source,bar_open_time_utc,volume,open_price,high_price,low_price)
        VALUES(p_instrument_id,p_price_time,p_price,currency_value,source_value,p_bar_open_time,p_volume,
          p_open_price,p_high_price,p_low_price);
    END IF;
    SELECT price,price_time_utc,source INTO latest_price,latest_time,latest_source FROM asset_prices
      WHERE instrument_id=p_instrument_id ORDER BY price_time_utc DESC,NLSSORT(source,'NLS_SORT=BINARY'),id FETCH FIRST 1 ROW ONLY;
    UPDATE quote_cache SET price=latest_price,currency=currency_value,timestamp=latest_time,source=latest_source WHERE instrument_id=p_instrument_id;
    IF SQL%ROWCOUNT=0 THEN
      INSERT INTO quote_cache(instrument_id,price,currency,timestamp,source)
        VALUES(p_instrument_id,latest_price,currency_value,latest_time,latest_source);
    END IF;
    audit_event(p_user,p_audit_action,p_instrument_id,source_value);
  END;

  PROCEDURE put_price(p_token VARCHAR2,p_instrument_id RAW,p_price_time TIMESTAMP WITH TIME ZONE,
    p_price NUMBER,p_currency VARCHAR2,p_source VARCHAR2,
    p_bar_open_time TIMESTAMP WITH TIME ZONE DEFAULT NULL,p_volume NUMBER DEFAULT NULL,
    p_open_price NUMBER DEFAULT NULL,p_high_price NUMBER DEFAULT NULL,p_low_price NUMBER DEFAULT NULL) IS
    user_value RAW(16);
  BEGIN
    SAVEPOINT market_api; user_value:=pkg_auth.require_admin(p_token);
    save_price_internal(user_value,p_instrument_id,p_price_time,p_price,p_currency,p_source,'MarketPriceSaved',
      p_bar_open_time,p_volume,p_open_price,p_high_price,p_low_price);
  EXCEPTION
    WHEN NO_DATA_FOUND THEN ROLLBACK TO market_api; RAISE_APPLICATION_ERROR(-20701,'Instrument unavailable');
    WHEN OTHERS THEN ROLLBACK TO market_api; RAISE;
  END;

  PROCEDURE upsert_provider_price(p_token VARCHAR2,p_instrument_id RAW,p_price_time TIMESTAMP WITH TIME ZONE,
    p_price NUMBER,p_currency VARCHAR2,p_source VARCHAR2,
    p_bar_open_time TIMESTAMP WITH TIME ZONE DEFAULT NULL,p_volume NUMBER DEFAULT NULL,
    p_open_price NUMBER DEFAULT NULL,p_high_price NUMBER DEFAULT NULL,p_low_price NUMBER DEFAULT NULL) IS
    user_value RAW(16);
  BEGIN
    SAVEPOINT market_api;
    user_value:=pkg_auth.require_user(p_token);
    IF TRIM(p_source) IS NULL OR TRIM(p_source) NOT IN ('Alpaca','Binance') THEN
      RAISE_APPLICATION_ERROR(-20700,'Unsupported external market provider source');
    END IF;
    save_price_internal(user_value,p_instrument_id,p_price_time,p_price,p_currency,p_source,'MarketPriceSynced',
      p_bar_open_time,p_volume,p_open_price,p_high_price,p_low_price);
  EXCEPTION
    WHEN NO_DATA_FOUND THEN ROLLBACK TO market_api; RAISE_APPLICATION_ERROR(-20701,'Instrument unavailable');
    WHEN OTHERS THEN ROLLBACK TO market_api; RAISE;
  END;

  PROCEDURE save_rate_internal(p_user RAW,p_rate_date DATE,p_from_currency VARCHAR2,
    p_to_currency VARCHAR2,p_rate NUMBER,p_source VARCHAR2,p_audit_action VARCHAR2) IS
    from_value VARCHAR2(3); to_value VARCHAR2(3); lock_value VARCHAR2(3); source_value VARCHAR2(255);
  BEGIN
    positive_number(p_rate);
    IF p_rate_date IS NULL OR TRUNC(p_rate_date)>TRUNC(CAST(SYS_EXTRACT_UTC(SYSTIMESTAMP) AS DATE))
      OR TRIM(p_from_currency) IS NULL OR LENGTH(TRIM(p_from_currency))<>3
      OR TRIM(p_to_currency) IS NULL OR LENGTH(TRIM(p_to_currency))<>3
      OR TRIM(p_source) IS NULL OR LENGTH(TRIM(p_source))>255 THEN RAISE_APPLICATION_ERROR(-20700,'Invalid exchange rate parameters'); END IF;
    from_value:=UPPER(TRIM(p_from_currency)); to_value:=UPPER(TRIM(p_to_currency)); source_value:=TRIM(p_source);
    currency_exists(from_value); currency_exists(to_value);
    IF from_value=to_value AND p_rate<>1 THEN RAISE_APPLICATION_ERROR(-20700,'Identity rate must equal one'); END IF;
    SELECT code INTO lock_value FROM currencies WHERE code=from_value FOR UPDATE;
    UPDATE exchange_rates SET rate=p_rate WHERE rate_date=TRUNC(p_rate_date) AND from_currency=from_value AND to_currency=to_value AND source=source_value;
    IF SQL%ROWCOUNT=0 THEN
      INSERT INTO exchange_rates(rate_date,from_currency,to_currency,rate,source) VALUES(TRUNC(p_rate_date),from_value,to_value,p_rate,source_value);
    END IF;
    audit_event(p_user,p_audit_action,NULL,source_value);
  END;

  PROCEDURE put_exchange_rate(p_token VARCHAR2,p_rate_date DATE,p_from_currency VARCHAR2,
    p_to_currency VARCHAR2,p_rate NUMBER,p_source VARCHAR2) IS
    user_value RAW(16);
  BEGIN
    SAVEPOINT market_api; user_value:=pkg_auth.require_admin(p_token);
    save_rate_internal(user_value,p_rate_date,p_from_currency,p_to_currency,p_rate,p_source,'ExchangeRateSaved');
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO market_api; RAISE;
  END;

  PROCEDURE upsert_provider_exchange_rate(p_token VARCHAR2,p_rate_date DATE,p_from_currency VARCHAR2,
    p_to_currency VARCHAR2,p_rate NUMBER,p_source VARCHAR2) IS
    user_value RAW(16);
  BEGIN
    SAVEPOINT market_api;
    user_value:=pkg_auth.require_user(p_token);
    IF TRIM(p_source) IS NULL OR TRIM(p_source) NOT IN ('NBRB') THEN
      RAISE_APPLICATION_ERROR(-20700,'Unsupported external exchange rate source');
    END IF;
    save_rate_internal(user_value,p_rate_date,p_from_currency,p_to_currency,p_rate,p_source,'ExchangeRateSynced');
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO market_api; RAISE;
  END;

  PROCEDURE get_price_history(p_token VARCHAR2,p_instrument_id RAW,p_from_time TIMESTAMP WITH TIME ZONE,
    p_to_time TIMESTAMP WITH TIME ZONE,p_result OUT SYS_REFCURSOR,p_include_bar_metadata NUMBER DEFAULT 0) IS user_value RAW(16);
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    IF p_from_time IS NULL OR p_to_time IS NULL OR p_from_time>p_to_time THEN RAISE_APPLICATION_ERROR(-20700,'Invalid history interval'); END IF;
    IF p_include_bar_metadata=1 THEN
      OPEN p_result FOR SELECT RAWTOHEX(instrument_id) AS instrument_id,price_time_utc,price,currency,source,
        bar_open_time_utc,volume,open_price,high_price,low_price FROM asset_prices
        WHERE instrument_id=p_instrument_id AND price_time_utc BETWEEN p_from_time AND p_to_time
        ORDER BY price_time_utc,NLSSORT(source,'NLS_SORT=BINARY'),id;
      RETURN;
    END IF;
    OPEN p_result FOR SELECT RAWTOHEX(instrument_id) AS instrument_id,price_time_utc,price,currency,source FROM asset_prices
      WHERE instrument_id=p_instrument_id AND price_time_utc BETWEEN p_from_time AND p_to_time
      ORDER BY price_time_utc,NLSSORT(source,'NLS_SORT=BINARY'),id;
  END;

  PROCEDURE search_instruments(p_token VARCHAR2,p_query VARCHAR2 DEFAULT NULL,p_type VARCHAR2 DEFAULT NULL,
    p_currency VARCHAR2 DEFAULT NULL,p_offset NUMBER DEFAULT 0,p_limit NUMBER DEFAULT 50,
    p_total_count OUT NUMBER,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
    query_norm VARCHAR2(255):=UPPER(TRIM(p_query));
    type_norm VARCHAR2(64):=TRIM(p_type);
    currency_norm VARCHAR2(10):=UPPER(TRIM(p_currency));
    offset_val NUMBER:=NVL(p_offset,0);
    limit_val NUMBER:=NVL(p_limit,50);
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    IF (type_norm IS NOT NULL AND type_norm NOT IN ('Stock','ETF','Cryptocurrency'))
      OR (currency_norm IS NOT NULL AND LENGTH(currency_norm)<>3)
      OR offset_val<0 OR offset_val<>TRUNC(offset_val) OR offset_val>1000000
      OR limit_val<1 OR limit_val>200 OR limit_val<>TRUNC(limit_val) THEN
      RAISE_APPLICATION_ERROR(-20700,'Invalid instrument search parameters');
    END IF;

    SELECT COUNT(*) INTO p_total_count FROM instruments i
      WHERE (type_norm IS NULL OR i.type=type_norm)
        AND (currency_norm IS NULL OR i.currency=currency_norm)
        AND (query_norm IS NULL OR INSTR(UPPER(i.ticker),query_norm)>0 OR INSTR(UPPER(i.name),query_norm)>0);

    OPEN p_result FOR
      SELECT RAWTOHEX(i.id) AS instrument_id,i.ticker,i.name,i.type AS instrument_type,
        i.currency AS currency_code,i.exchange,i.isin,
        q.price AS last_price,q.timestamp AS last_price_time,q.source AS last_price_source
      FROM instruments i
      LEFT JOIN quote_cache q ON q.instrument_id=i.id
      WHERE (type_norm IS NULL OR i.type=type_norm)
        AND (currency_norm IS NULL OR i.currency=currency_norm)
        AND (query_norm IS NULL OR INSTR(UPPER(i.ticker),query_norm)>0 OR INSTR(UPPER(i.name),query_norm)>0)
      ORDER BY
        CASE WHEN query_norm IS NOT NULL AND UPPER(i.ticker)=query_norm THEN 0
             WHEN query_norm IS NOT NULL AND INSTR(UPPER(i.ticker),query_norm)=1 THEN 1
             ELSE 2 END,
        i.ticker,i.currency,i.id
      OFFSET offset_val ROWS FETCH NEXT limit_val ROWS ONLY;
  END;

  PROCEDURE get_instrument_by_id(p_token VARCHAR2,p_instrument_id RAW,p_result OUT SYS_REFCURSOR) IS
    user_value RAW(16);
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    OPEN p_result FOR
      SELECT RAWTOHEX(i.id) AS instrument_id,i.ticker,i.name,i.type AS instrument_type,
        i.currency AS currency_code,i.exchange,i.isin,
        q.price AS last_price,q.timestamp AS last_price_time,q.source AS last_price_source
      FROM instruments i
      LEFT JOIN quote_cache q ON q.instrument_id=i.id
      WHERE i.id=p_instrument_id;
  END;
END pkg_market;
/

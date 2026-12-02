WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;

DECLARE
  v_admin_id RAW(16) := SYS_GUID();
  v_user_id RAW(16) := SYS_GUID();
  v_token_admin VARCHAR2(64) := RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  v_token_user VARCHAR2(64) := RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));

  v_stock_1 RAW(16) := SYS_GUID();
  v_stock_2 RAW(16) := SYS_GUID();
  v_etf_1 RAW(16) := SYS_GUID();
  v_etf_2 RAW(16) := SYS_GUID();
  v_crypto_1 RAW(16) := SYS_GUID();
  v_crypto_2 RAW(16) := SYS_GUID();
  v_short_inst RAW(16) := SYS_GUID();

  v_run_stock RAW(16);
  v_run_crypto RAW(16);
  v_run_cluster RAW(16);
  v_tmp_run RAW(16);
  v_cur SYS_REFCURSOR;
  v_clob CLOB;
  v_obj JSON_OBJECT_T;
  v_arr JSON_ARRAY_T;
  v_qm JSON_OBJECT_T;
  v_cnt NUMBER;
  v_code NUMBER;
  v_weekend_cnt NUMBER;

  PROCEDURE check_true(p_cond BOOLEAN, p_name VARCHAR2) IS
  BEGIN
    IF p_cond IS NULL OR NOT p_cond THEN
      RAISE_APPLICATION_ERROR(-20991, p_name);
    END IF;
    DBMS_OUTPUT.PUT_LINE('PASS ' || p_name);
  END;

  PROCEDURE seed_bars(p_inst RAW, p_base NUMBER, p_drift NUMBER, p_amp NUMBER, p_days PLS_INTEGER, p_source VARCHAR2) IS
    v_start DATE := DATE '2025-06-01';
    v_px NUMBER;
  BEGIN
    FOR d IN 0 .. (p_days - 1) LOOP
      v_px := ROUND(GREATEST(1, p_base + d * p_drift + SIN(d * 0.65) * p_amp), 4);
      INSERT INTO asset_prices(id, instrument_id, price_time_utc, price, currency, source)
      VALUES(SYS_GUID(), p_inst, CAST(v_start + d + 16/24 AS TIMESTAMP WITH TIME ZONE), v_px, 'USD', p_source);
    END LOOP;
  END;

  PROCEDURE cleanup IS
    e_no_model EXCEPTION;
    PRAGMA EXCEPTION_INIT(e_no_model, -40284);
  BEGIN
    FOR r IN (
      SELECT oracle_model_name
      FROM ml_training_runs
      WHERE id IN (v_run_stock, v_run_crypto, v_run_cluster)
        AND oracle_model_name IS NOT NULL
    ) LOOP
      BEGIN
        DBMS_DATA_MINING.DROP_MODEL(model_name => 'PROXIMA_OWNER.' || r.oracle_model_name, force => TRUE);
      EXCEPTION
        WHEN e_no_model THEN NULL;
      END;
    END LOOP;

    DELETE FROM ml_results
      WHERE training_run_id IN (v_run_stock, v_run_crypto, v_run_cluster)
         OR instrument_id IN (v_stock_1, v_stock_2, v_etf_1, v_etf_2, v_crypto_1, v_crypto_2, v_short_inst);
    DELETE FROM ml_training_runs
      WHERE id IN (v_run_stock, v_run_crypto, v_run_cluster)
         OR instrument_id IN (v_stock_1, v_stock_2, v_etf_1, v_etf_2, v_crypto_1, v_crypto_2, v_short_inst)
         OR id IN (
           SELECT id FROM ml_training_runs
           WHERE id NOT IN (SELECT DISTINCT training_run_id FROM ml_results)
             AND status IN ('Running', 'Failed')
             AND trained_at >= SYSTIMESTAMP - INTERVAL '10' MINUTE
         );
    DELETE FROM asset_prices WHERE instrument_id IN (v_stock_1, v_stock_2, v_etf_1, v_etf_2, v_crypto_1, v_crypto_2, v_short_inst);
    DELETE FROM instruments WHERE id IN (v_stock_1, v_stock_2, v_etf_1, v_etf_2, v_crypto_1, v_crypto_2, v_short_inst);
    DELETE FROM audit_log WHERE user_id IN (v_admin_id, v_user_id);
    DELETE FROM auth_sessions WHERE user_id IN (v_admin_id, v_user_id);
    DELETE FROM users WHERE id IN (v_admin_id, v_user_id);
    COMMIT;
  END;
BEGIN
  INSERT INTO users(id, login, display_name, role, password_hash, account_status)
    VALUES(v_admin_id, 'ml_adm_' || RAWTOHEX(v_admin_id), 'ML Admin', 'Admin', 'unusable-fixture', 'Active');
  INSERT INTO users(id, login, display_name, role, password_hash, account_status)
    VALUES(v_user_id, 'ml_usr_' || RAWTOHEX(v_user_id), 'ML Investor', 'PrivateInvestor', 'unusable-fixture', 'Active');
  INSERT INTO auth_sessions(user_id, token_hash, expires_at)
    VALUES(v_admin_id, DBMS_CRYPTO.HASH(HEXTORAW(v_token_admin), DBMS_CRYPTO.HASH_SH256), SYSTIMESTAMP + INTERVAL '1' HOUR);
  INSERT INTO auth_sessions(user_id, token_hash, expires_at)
    VALUES(v_user_id, DBMS_CRYPTO.HASH(HEXTORAW(v_token_user), DBMS_CRYPTO.HASH_SH256), SYSTIMESTAMP + INTERVAL '1' HOUR);

  INSERT INTO instruments(id, ticker, name, type, currency) VALUES(v_stock_1, 'MLST1_' || SUBSTR(RAWTOHEX(v_stock_1),1,6), 'ML Stock LowVol', 'Stock', 'USD');
  INSERT INTO instruments(id, ticker, name, type, currency) VALUES(v_stock_2, 'MLST2_' || SUBSTR(RAWTOHEX(v_stock_2),1,6), 'ML Stock Steady', 'Stock', 'USD');
  INSERT INTO instruments(id, ticker, name, type, currency) VALUES(v_etf_1, 'MLETF1_' || SUBSTR(RAWTOHEX(v_etf_1),1,6), 'ML ETF Balanced', 'ETF', 'USD');
  INSERT INTO instruments(id, ticker, name, type, currency) VALUES(v_etf_2, 'MLETF2_' || SUBSTR(RAWTOHEX(v_etf_2),1,6), 'ML ETF Growth', 'ETF', 'USD');
  INSERT INTO instruments(id, ticker, name, type, currency) VALUES(v_crypto_1, 'MLCR1_' || SUBSTR(RAWTOHEX(v_crypto_1),1,6), 'ML Crypto Alpha', 'Cryptocurrency', 'USD');
  INSERT INTO instruments(id, ticker, name, type, currency) VALUES(v_crypto_2, 'MLCR2_' || SUBSTR(RAWTOHEX(v_crypto_2),1,6), 'ML Crypto Beta', 'Cryptocurrency', 'USD');
  INSERT INTO instruments(id, ticker, name, type, currency) VALUES(v_short_inst, 'MLSH_' || SUBSTR(RAWTOHEX(v_short_inst),1,6), 'ML Short History', 'Stock', 'USD');

  seed_bars(v_stock_1, 120, 0.15, 0.8, 45, 'Alpaca');
  seed_bars(v_stock_2, 95, 0.12, 1.0, 45, 'Alpaca');
  seed_bars(v_etf_1, 200, 0.25, 3.0, 45, 'Alpaca');
  seed_bars(v_etf_2, 160, 0.30, 3.8, 45, 'Alpaca');
  seed_bars(v_crypto_1, 1000, 14.0, 140.0, 45, 'Binance');
  seed_bars(v_crypto_2, 800, 11.0, 115.0, 45, 'Binance');
  seed_bars(v_short_inst, 50, 0.1, 0.5, 10, 'Alpaca');
  COMMIT;

  -- 1. инвестор не имеет права обучать или читать админ-журнал
  BEGIN
    v_code := 0;
    pkg_ml.train_price_forecast(v_token_user, v_stock_1, v_tmp_run);
  EXCEPTION WHEN OTHERS THEN v_code := SQLCODE;
  END;
  check_true(v_code = -20760, 'ml_rejects_non_admin_train_forecast');

  BEGIN
    v_code := 0;
    pkg_ml.train_asset_clustering(v_token_user, 3, v_tmp_run);
  EXCEPTION WHEN OTHERS THEN v_code := SQLCODE;
  END;
  check_true(v_code = -20760, 'ml_rejects_non_admin_clustering');

  BEGIN
    v_code := 0;
    pkg_ml.list_training_runs(v_token_user, 10, v_cur);
  EXCEPTION WHEN OTHERS THEN v_code := SQLCODE;
  END;
  check_true(v_code = -20760, 'ml_rejects_non_admin_list_runs');

  -- 2. инструмент с < 30 барами отклоняется
  BEGIN
    v_code := 0;
    pkg_ml.train_price_forecast(v_token_admin, v_short_inst, v_tmp_run);
  EXCEPTION WHEN OTHERS THEN v_code := SQLCODE;
  END;
  check_true(v_code = -20761, 'ml_rejects_short_history');

  -- 3. ML-1 для Stock (5 торговых дней без выходных)
  pkg_ml.train_price_forecast(v_token_admin, v_stock_1, v_run_stock);
  SELECT COUNT(*) INTO v_cnt FROM dba_mining_models m
  JOIN ml_training_runs r ON r.oracle_model_name = m.model_name
  WHERE m.owner = 'PROXIMA_OWNER' AND r.id = v_run_stock;
  check_true(v_cnt = 1, 'ml1_stock_model_persisted_in_oracle');

  SELECT COUNT(*),
         SUM(CASE WHEN TO_CHAR(forecast_date, 'DY', 'NLS_DATE_LANGUAGE=ENGLISH') IN ('SAT','SUN') THEN 1 ELSE 0 END)
  INTO v_cnt, v_weekend_cnt
  FROM ml_results WHERE training_run_id = v_run_stock AND result_type = 'PRICE_FORECAST';
  check_true(v_cnt = 5 AND v_weekend_cnt = 0, 'ml1_stock_five_business_days_no_weekends');

  -- 4. ML-1 для Crypto (5 календарных дней, ровно +5 от последней даты)
  pkg_ml.train_price_forecast(v_token_admin, v_crypto_1, v_run_crypto);
  SELECT COUNT(*) INTO v_cnt FROM ml_results WHERE training_run_id = v_run_crypto AND result_type = 'PRICE_FORECAST';
  check_true(v_cnt = 5, 'ml1_crypto_five_calendar_days');

  -- 5. инвестор читает обученный прогноз и необученный инструмент
  pkg_ml.get_instrument_forecast(v_token_user, v_stock_1, v_clob);
  v_obj := JSON_OBJECT_T.parse(v_clob);
  check_true(v_obj.get_String('status') = 'READY', 'ml1_investor_reads_ready_forecast');
  v_arr := v_obj.get_Array('forecast');
  check_true(v_arr.get_size = 5, 'ml1_investor_gets_five_points');
  v_qm := v_obj.get_Object('run').get_Object('quality_metrics');
  check_true(v_qm.has('mae') AND v_qm.has('rmse') AND v_qm.has('naive_rmse') AND v_qm.get_Number('holdout_rows') >= 5, 'ml1_holdout_metrics_present');

  pkg_ml.get_instrument_forecast(v_token_user, v_short_inst, v_clob);
  v_obj := JSON_OBJECT_T.parse(v_clob);
  check_true(v_obj.get_String('status') = 'NOT_TRAINED', 'ml1_untrained_returns_not_trained');

  -- 6. ML-3 кластеризация и отказ при k вне 2..8
  BEGIN
    v_code := 0;
    pkg_ml.train_asset_clustering(v_token_admin, 1, v_tmp_run);
  EXCEPTION WHEN OTHERS THEN v_code := SQLCODE;
  END;
  check_true(v_code = -20761, 'ml3_rejects_k_below_2');

  pkg_ml.train_asset_clustering(v_token_admin, 3, v_run_cluster);
  pkg_ml.get_latest_clustering(v_token_user, v_clob);
  v_obj := JSON_OBJECT_T.parse(v_clob);
  check_true(v_obj.get_String('status') = 'READY', 'ml3_investor_reads_clustering');
  check_true(v_obj.get_Array('members').get_size >= 6, 'ml3_members_scored');
  check_true(v_obj.get_Object('run').get_Number('actual_clusters_count') >= 2, 'ml3_multiple_clusters_found');

  cleanup;
  DBMS_OUTPUT.PUT_LINE('ALL 117_ml_tests PASSED');
EXCEPTION
  WHEN OTHERS THEN
    DECLARE
      v_err VARCHAR2(4000) := SQLERRM;
    BEGIN
      cleanup;
      RAISE_APPLICATION_ERROR(-20990, '117_ml_tests failed: ' || v_err);
    END;
END;
/

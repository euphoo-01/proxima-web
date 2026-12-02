WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK

CREATE OR REPLACE PACKAGE pkg_ml AUTHID DEFINER AS
  PROCEDURE list_instrument_readiness(p_token VARCHAR2, p_result OUT SYS_REFCURSOR);
  PROCEDURE list_training_runs(p_token VARCHAR2, p_limit NUMBER DEFAULT 30, p_result OUT SYS_REFCURSOR);
  PROCEDURE train_price_forecast(p_token VARCHAR2, p_instrument_id RAW, p_run_id OUT RAW);
  PROCEDURE train_asset_clustering(p_token VARCHAR2, p_k NUMBER DEFAULT 3, p_run_id OUT RAW);
  PROCEDURE list_latest_forecasts(p_token VARCHAR2, p_result OUT SYS_REFCURSOR);
  PROCEDURE get_instrument_forecast(p_token VARCHAR2, p_instrument_id RAW, p_result OUT CLOB);
  PROCEDURE get_latest_clustering(p_token VARCHAR2, p_result OUT CLOB);
END pkg_ml;
/

CREATE OR REPLACE PACKAGE BODY pkg_ml AS
  TYPE num_table IS TABLE OF NUMBER INDEX BY PLS_INTEGER;

  FUNCTION require_admin(p_token VARCHAR2) RETURN RAW IS
    v_user_id RAW(16);
    v_role users.role%TYPE;
  BEGIN
    v_user_id := pkg_auth.require_user(p_token);
    SELECT role INTO v_role FROM users WHERE id = v_user_id;
    IF v_role <> 'Admin' THEN
      RAISE_APPLICATION_ERROR(-20760, 'Administrator role required');
    END IF;
    RETURN v_user_id;
  END;

  PROCEDURE audit_event(p_user RAW, p_action VARCHAR2, p_resource RAW, p_detail VARCHAR2 DEFAULT NULL) IS
  BEGIN
    INSERT INTO audit_log(user_id, action, timestamp, metadata_json)
      VALUES(
        p_user,
        p_action,
        SYSTIMESTAMP,
        JSON_OBJECT(
          'resource_id' VALUE CASE WHEN p_resource IS NOT NULL THEN RAWTOHEX(p_resource) ELSE NULL END,
          'detail' VALUE p_detail
          RETURNING CLOB
        )
      );
  END;

  FUNCTION ensure_ml_model(
    p_name VARCHAR2,
    p_task_type VARCHAR2,
    p_algorithm VARCHAR2
  ) RETURN RAW IS
    v_id RAW(16);
  BEGIN
    SELECT id INTO v_id
    FROM ml_models
    WHERE task_type = p_task_type AND algorithm = p_algorithm
    ORDER BY created_at ASC, id ASC
    FETCH FIRST 1 ROWS ONLY;
    RETURN v_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      v_id := SYS_GUID();
      INSERT INTO ml_models(id, name, task_type, algorithm, is_active)
      VALUES(v_id, p_name, p_task_type, p_algorithm, 1);
      RETURN v_id;
  END;

  PROCEDURE safe_drop_model(p_model_name VARCHAR2) IS
    e_no_model EXCEPTION;
    PRAGMA EXCEPTION_INIT(e_no_model, -40284);
  BEGIN
    IF p_model_name IS NOT NULL THEN
      DBMS_DATA_MINING.DROP_MODEL(model_name => p_model_name, force => TRUE);
    END IF;
  EXCEPTION
    WHEN e_no_model THEN NULL;
    WHEN OTHERS THEN NULL;
  END;

  FUNCTION next_forecast_date(p_date DATE, p_instrument_type VARCHAR2) RETURN DATE IS
    v_next DATE := p_date + 1;
    v_day VARCHAR2(10);
  BEGIN
    IF p_instrument_type = 'Cryptocurrency' THEN
      RETURN v_next;
    END IF;
    LOOP
      v_day := TO_CHAR(v_next, 'DY', 'NLS_DATE_LANGUAGE=ENGLISH');
      EXIT WHEN v_day NOT IN ('SAT', 'SUN');
      v_next := v_next + 1;
    END LOOP;
    RETURN v_next;
  END;

  PROCEDURE list_instrument_readiness(p_token VARCHAR2, p_result OUT SYS_REFCURSOR) IS
    v_admin RAW(16);
  BEGIN
    v_admin := require_admin(p_token);
    OPEN p_result FOR
      WITH daily_by_source AS (
        SELECT
          instrument_id,
          source,
          COUNT(DISTINCT TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS daily_bars,
          MIN(TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS min_date,
          MAX(TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS max_date,
          ROW_NUMBER() OVER (
            PARTITION BY instrument_id
            ORDER BY COUNT(DISTINCT TRUNC(SYS_EXTRACT_UTC(price_time_utc))) DESC, MAX(price_time_utc) DESC, source ASC
          ) AS src_rn
        FROM asset_prices
        WHERE price > 0
        GROUP BY instrument_id, source
      ),
      latest_ml1 AS (
        SELECT
          r.instrument_id,
          r.id AS run_id,
          r.trained_at,
          r.quality_metrics,
          ROW_NUMBER() OVER (PARTITION BY r.instrument_id ORDER BY r.trained_at DESC, r.id DESC) AS run_rn
        FROM ml_training_runs r
        JOIN ml_models m ON m.id = r.model_id
        WHERE m.task_type = 'PRICE_FORECAST' AND r.status = 'Completed'
      )
      SELECT
        RAWTOHEX(i.id) AS instrument_id,
        i.ticker,
        i.name AS instrument_name,
        i.type AS instrument_type,
        i.currency,
        NVL(d.daily_bars, 0) AS daily_bars,
        d.min_date,
        d.max_date,
        d.source AS primary_source,
        CASE WHEN NVL(d.daily_bars, 0) >= 30 THEN 1 ELSE 0 END AS forecast_ready,
        CASE WHEN NVL(d.daily_bars, 0) >= 20 THEN 1 ELSE 0 END AS cluster_ready,
        RAWTOHEX(l.run_id) AS last_run_id,
        l.trained_at AS last_trained_at,
        l.quality_metrics AS last_quality_metrics
      FROM instruments i
      LEFT JOIN daily_by_source d ON d.instrument_id = i.id AND d.src_rn = 1
      LEFT JOIN latest_ml1 l ON l.instrument_id = i.id AND l.run_rn = 1
      ORDER BY NVL(d.daily_bars, 0) DESC, i.type ASC, i.ticker ASC;
  END;

  PROCEDURE list_training_runs(
    p_token VARCHAR2,
    p_limit NUMBER DEFAULT 30,
    p_result OUT SYS_REFCURSOR
  ) IS
    v_admin RAW(16);
    v_limit PLS_INTEGER;
  BEGIN
    v_admin := require_admin(p_token);
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 OR p_limit <> TRUNC(p_limit) THEN
      RAISE_APPLICATION_ERROR(-20761, 'Limit must be an integer between 1 and 200');
    END IF;
    v_limit := TRUNC(p_limit);

    OPEN p_result FOR
      SELECT
        RAWTOHEX(r.id) AS run_id,
        RAWTOHEX(r.model_id) AS model_id,
        m.name AS model_name,
        m.task_type,
        m.algorithm,
        RAWTOHEX(r.instrument_id) AS instrument_id,
        i.ticker,
        i.name AS instrument_name,
        i.type AS instrument_type,
        i.currency,
        r.oracle_model_name,
        r.trained_at,
        r.training_rows,
        r.train_from,
        r.train_to,
        r.status,
        r.quality_metrics
      FROM ml_training_runs r
      JOIN ml_models m ON m.id = r.model_id
      LEFT JOIN instruments i ON i.id = r.instrument_id
      ORDER BY r.trained_at DESC, r.id DESC
      FETCH FIRST v_limit ROWS ONLY;
  END;

  PROCEDURE train_price_forecast(
    p_token VARCHAR2,
    p_instrument_id RAW,
    p_run_id OUT RAW
  ) IS
    v_admin RAW(16);
    v_ticker instruments.ticker%TYPE;
    v_inst_type instruments.type%TYPE;
    v_currency instruments.currency%TYPE;
    v_source asset_prices.source%TYPE;
    v_daily_bars PLS_INTEGER := 0;
    v_min_date DATE;
    v_max_date DATE;
    v_feature_rows PLS_INTEGER;
    v_holdout_rows PLS_INTEGER;
    v_train_rows PLS_INTEGER;
    v_model_id RAW(16);
    v_run_id RAW(16);
    v_eval_model VARCHAR2(64);
    v_final_model VARCHAR2(64);
    v_settings DBMS_DATA_MINING.SETTING_LIST;
    v_source_sql_lit VARCHAR2(1000);
    v_inst_hex VARCHAR2(32);
    v_base_cte CLOB;
    v_eval_query CLOB;
    v_final_query CLOB;
    v_holdout_sql CLOB;
    v_holdout_cur SYS_REFCURSOR;
    v_case_id NUMBER;
    v_pred_ret NUMBER;
    v_cur_close NUMBER;
    v_next_close NUMBER;
    v_obs_date DATE;
    v_holdout_count PLS_INTEGER := 0;
    v_sum_abs_err NUMBER := 0;
    v_sum_sq_err NUMBER := 0;
    v_sum_pct_err NUMBER := 0;
    v_sum_naive_sq NUMBER := 0;
    v_holdout_from DATE;
    v_holdout_to DATE;
    v_mae NUMBER := 0;
    v_rmse NUMBER := 0;
    v_mape NUMBER := 0;
    v_naive_rmse NUMBER := 0;
    v_metrics_json JSON_OBJECT_T;
    v_metrics_clob CLOB;
    v_closes num_table;
    v_buf_cnt PLS_INTEGER := 0;
    v_avg5 NUMBER;
    v_avg10 NUMBER;
    v_mean_r NUMBER;
    v_var_r NUMBER;
    v_vol5 NUMBER;
    v_r1 NUMBER;
    v_r2 NUMBER;
    v_r5 NUMBER;
    v_ma5_ratio NUMBER;
    v_ma10_ratio NUMBER;
    v_pred_sql VARCHAR2(2000);
    v_next_price NUMBER;
    v_forecast_date DATE;
    v_calendar_mode VARCHAR2(32);
    v_idx PLS_INTEGER;
    v_err_msg VARCHAR2(500);
  BEGIN
    v_admin := require_admin(p_token);
    IF p_instrument_id IS NULL THEN
      RAISE_APPLICATION_ERROR(-20762, 'Instrument not found');
    END IF;

    BEGIN
      SELECT ticker, type, currency
      INTO v_ticker, v_inst_type, v_currency
      FROM instruments
      WHERE id = p_instrument_id;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        RAISE_APPLICATION_ERROR(-20762, 'Instrument not found');
    END;

    BEGIN
      SELECT source, daily_bars, min_dt, max_dt
      INTO v_source, v_daily_bars, v_min_date, v_max_date
      FROM (
        SELECT
          source,
          COUNT(DISTINCT TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS daily_bars,
          MIN(TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS min_dt,
          MAX(TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS max_dt,
          MAX(price_time_utc) AS latest_ts
        FROM asset_prices
        WHERE instrument_id = p_instrument_id AND price > 0
        GROUP BY source
        ORDER BY daily_bars DESC, latest_ts DESC, source ASC
      )
      FETCH FIRST 1 ROWS ONLY;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        v_daily_bars := 0;
    END;

    IF v_daily_bars < 30 THEN
      RAISE_APPLICATION_ERROR(
        -20761,
        'Insufficient daily price history for ML-1 forecast (minimum 30 daily bars required)'
      );
    END IF;

    v_feature_rows := v_daily_bars - 10;
    v_holdout_rows := GREATEST(5, FLOOR(v_feature_rows * 0.2));
    v_train_rows := v_feature_rows - v_holdout_rows;
    IF v_train_rows < 12 THEN
      RAISE_APPLICATION_ERROR(
        -20761,
        'Insufficient daily price history for ML-1 forecast (minimum 30 daily bars required)'
      );
    END IF;

    v_calendar_mode := CASE WHEN v_inst_type = 'Cryptocurrency' THEN 'CALENDAR_5D' ELSE 'TRADING_5D' END;
    v_model_id := ensure_ml_model(
      'Oracle GLM Ridge Price Forecast (ML-1)',
      'PRICE_FORECAST',
      'ALGO_GENERALIZED_LINEAR_MODEL'
    );
    v_run_id := SYS_GUID();
    v_eval_model := 'ML_EV_' || SUBSTR(RAWTOHEX(v_run_id), 1, 16);
    v_final_model := 'ML_GLM_' || SUBSTR(RAWTOHEX(v_run_id), 1, 16);
    v_inst_hex := RAWTOHEX(p_instrument_id);
    v_source_sql_lit := '''' || REPLACE(v_source, '''', '''''') || '''';

    v_settings(DBMS_DATA_MINING.algo_name) := DBMS_DATA_MINING.algo_generalized_linear_model;
    v_settings(DBMS_DATA_MINING.prep_auto) := DBMS_DATA_MINING.prep_auto_on;
    v_settings(DBMS_DATA_MINING.glms_ridge_regression) := DBMS_DATA_MINING.glms_ridge_reg_enable;
    v_settings(DBMS_DATA_MINING.glms_ridge_value) := '0.05';

    v_base_cte :=
      'WITH raw_daily AS (' ||
      '  SELECT TRUNC(SYS_EXTRACT_UTC(price_time_utc)) AS price_date, price AS close_price, ' ||
      '    ROW_NUMBER() OVER (PARTITION BY TRUNC(SYS_EXTRACT_UTC(price_time_utc)) ORDER BY price_time_utc DESC) AS day_rn ' ||
      '  FROM proxima_owner.asset_prices ' ||
      '  WHERE instrument_id = HEXTORAW(''' || v_inst_hex || ''') ' ||
      '    AND source = ' || v_source_sql_lit || ' ' ||
      '    AND price > 0 ' ||
      '), ordered AS (' ||
      '  SELECT price_date, close_price, ROW_NUMBER() OVER (ORDER BY price_date ASC) AS rn ' ||
      '  FROM raw_daily WHERE day_rn = 1 ' ||
      '), lags AS (' ||
      '  SELECT rn, price_date, close_price, ' ||
      '    LAG(close_price, 1) OVER (ORDER BY rn) AS p1, ' ||
      '    LAG(close_price, 2) OVER (ORDER BY rn) AS p2, ' ||
      '    LAG(close_price, 5) OVER (ORDER BY rn) AS p5, ' ||
      '    LEAD(close_price, 1) OVER (ORDER BY rn) AS next_close, ' ||
      '    AVG(close_price) OVER (ORDER BY rn ROWS BETWEEN 4 PRECEDING AND CURRENT ROW) AS ma5, ' ||
      '    AVG(close_price) OVER (ORDER BY rn ROWS BETWEEN 9 PRECEDING AND CURRENT ROW) AS ma10 ' ||
      '  FROM ordered ' ||
      '), feats AS (' ||
      '  SELECT rn AS case_id, price_date, close_price, next_close, ' ||
      '    (close_price - p1) / NULLIF(p1, 0) AS ret_1, ' ||
      '    (close_price - p2) / NULLIF(p2, 0) AS ret_2, ' ||
      '    (close_price - p5) / NULLIF(p5, 0) AS ret_5, ' ||
      '    (close_price / NULLIF(ma5, 0)) - 1 AS ma5_ratio, ' ||
      '    (close_price / NULLIF(ma10, 0)) - 1 AS ma10_ratio, ' ||
      '    (next_close - close_price) / NULLIF(close_price, 0) AS target_ret ' ||
      '  FROM lags ' ||
      '), win_feats AS (' ||
      '  SELECT case_id, price_date, close_price, next_close, ret_1, ret_2, ret_5, ma5_ratio, ma10_ratio, ' ||
      '    NVL(STDDEV(ret_1) OVER (ORDER BY case_id ROWS BETWEEN 4 PRECEDING AND CURRENT ROW), 0) AS vol_5, ' ||
      '    target_ret ' ||
      '  FROM feats ' ||
      ') ';

    v_eval_query :=
      v_base_cte ||
      'SELECT case_id, ret_1, ret_2, ret_5, ma5_ratio, ma10_ratio, vol_5, target_ret ' ||
      'FROM win_feats WHERE case_id BETWEEN 10 AND ' || TO_CHAR(9 + v_train_rows);

    v_final_query :=
      v_base_cte ||
      'SELECT case_id, ret_1, ret_2, ret_5, ma5_ratio, ma10_ratio, vol_5, target_ret ' ||
      'FROM win_feats WHERE case_id BETWEEN 10 AND ' || TO_CHAR(v_daily_bars - 1);

    BEGIN
      safe_drop_model(v_eval_model);
      DBMS_DATA_MINING.CREATE_MODEL2(
        model_name          => v_eval_model,
        mining_function     => DBMS_DATA_MINING.regression,
        data_query          => v_eval_query,
        set_list            => v_settings,
        case_id_column_name => 'CASE_ID',
        target_column_name  => 'TARGET_RET'
      );

      v_holdout_sql :=
        v_base_cte ||
        'SELECT case_id, price_date, close_price, next_close, ' ||
        '  PREDICTION("' || v_eval_model || '" USING ret_1, ret_2, ret_5, ma5_ratio, ma10_ratio, vol_5) AS pred_ret ' ||
        'FROM win_feats ' ||
        'WHERE case_id BETWEEN ' || TO_CHAR(10 + v_train_rows) || ' AND ' || TO_CHAR(v_daily_bars - 1) ||
        ' ORDER BY case_id ASC';

      OPEN v_holdout_cur FOR v_holdout_sql;
      LOOP
        FETCH v_holdout_cur INTO v_case_id, v_obs_date, v_cur_close, v_next_close, v_pred_ret;
        EXIT WHEN v_holdout_cur%NOTFOUND;
        v_holdout_count := v_holdout_count + 1;
        IF v_holdout_from IS NULL THEN
          v_holdout_from := v_obs_date;
        END IF;
        v_holdout_to := v_obs_date;
        v_pred_ret := LEAST(0.15, GREATEST(-0.15, NVL(v_pred_ret, 0)));
        v_next_price := v_cur_close * (1 + v_pred_ret);
        v_sum_abs_err := v_sum_abs_err + ABS(v_next_price - v_next_close);
        v_sum_sq_err := v_sum_sq_err + POWER(v_next_price - v_next_close, 2);
        v_sum_pct_err := v_sum_pct_err + ABS(v_next_price - v_next_close) / NULLIF(v_next_close, 0);
        v_sum_naive_sq := v_sum_naive_sq + POWER(v_cur_close - v_next_close, 2);
      END LOOP;
      CLOSE v_holdout_cur;

      safe_drop_model(v_eval_model);

      IF v_holdout_count = 0 THEN
        RAISE_APPLICATION_ERROR(-20763, 'Holdout evaluation produced zero scored observations');
      END IF;

      v_mae := v_sum_abs_err / v_holdout_count;
      v_rmse := SQRT(v_sum_sq_err / v_holdout_count);
      v_mape := (v_sum_pct_err / v_holdout_count) * 100;
      v_naive_rmse := SQRT(v_sum_naive_sq / v_holdout_count);

      safe_drop_model(v_final_model);
      DBMS_DATA_MINING.CREATE_MODEL2(
        model_name          => v_final_model,
        mining_function     => DBMS_DATA_MINING.regression,
        data_query          => v_final_query,
        set_list            => v_settings,
        case_id_column_name => 'CASE_ID',
        target_column_name  => 'TARGET_RET'
      );

      FOR r IN (
        SELECT price_date, close_price
        FROM (
          SELECT
            TRUNC(SYS_EXTRACT_UTC(price_time_utc)) AS price_date,
            price AS close_price,
            ROW_NUMBER() OVER (PARTITION BY TRUNC(SYS_EXTRACT_UTC(price_time_utc)) ORDER BY price_time_utc DESC) AS day_rn
          FROM asset_prices
          WHERE instrument_id = p_instrument_id AND source = v_source AND price > 0
        )
        WHERE day_rn = 1
        ORDER BY price_date DESC
        FETCH FIRST 12 ROWS ONLY
      ) LOOP
        v_buf_cnt := v_buf_cnt + 1;
        v_closes(v_buf_cnt) := r.close_price;
        IF v_buf_cnt = 1 THEN
          v_forecast_date := r.price_date;
        END IF;
      END LOOP;

      -- разворачиваем буфер в хронологический порядок от старых к последним закрытиям
      DECLARE
        v_ordered num_table;
        v_last_obs_price NUMBER;
        v_r_hist num_table;
      BEGIN
        FOR j IN 1 .. v_buf_cnt LOOP
          v_ordered(j) := v_closes(v_buf_cnt - j + 1);
        END LOOP;
        v_last_obs_price := v_ordered(v_buf_cnt);

        v_metrics_json := JSON_OBJECT_T();
        v_metrics_json.put('algorithm', 'ALGO_GENERALIZED_LINEAR_MODEL');
        v_metrics_json.put('regularization', 'Ridge 0.05');
        v_metrics_json.put('calendar_mode', v_calendar_mode);
        v_metrics_json.put('horizon_days', 5);
        v_metrics_json.put('source', v_source);
        v_metrics_json.put('price_bars_total', v_daily_bars);
        v_metrics_json.put('train_rows', v_train_rows);
        v_metrics_json.put('holdout_rows', v_holdout_count);
        v_metrics_json.put('holdout_from', TO_CHAR(v_holdout_from, 'YYYY-MM-DD'));
        v_metrics_json.put('holdout_to', TO_CHAR(v_holdout_to, 'YYYY-MM-DD'));
        v_metrics_json.put('last_observed_date', TO_CHAR(v_forecast_date, 'YYYY-MM-DD'));
        v_metrics_json.put('last_observed_price', ROUND(v_last_obs_price, 6));
        v_metrics_json.put('mae', ROUND(v_mae, 6));
        v_metrics_json.put('rmse', ROUND(v_rmse, 6));
        v_metrics_json.put('mape_percent', ROUND(v_mape, 4));
        v_metrics_json.put('naive_rmse', ROUND(v_naive_rmse, 6));
        v_metrics_clob := v_metrics_json.to_clob();

        INSERT INTO ml_training_runs(
          id, model_id, instrument_id, oracle_model_name, trained_at,
          training_rows, train_from, train_to, quality_metrics, status
        ) VALUES (
          v_run_id, v_model_id, p_instrument_id, v_final_model, SYSTIMESTAMP,
          v_feature_rows, v_min_date, v_max_date, v_metrics_clob, 'Completed'
        );

        v_pred_sql :=
          'SELECT PREDICTION("' || v_final_model || '" USING :b1 AS RET_1, :b2 AS RET_2, :b3 AS RET_5, :b4 AS MA5_RATIO, :b5 AS MA10_RATIO, :b6 AS VOL_5) FROM dual';

        v_idx := v_buf_cnt;
        FOR step_i IN 1 .. 5 LOOP
          v_r1 := (v_ordered(v_idx) - v_ordered(v_idx - 1)) / v_ordered(v_idx - 1);
          v_r2 := (v_ordered(v_idx) - v_ordered(v_idx - 2)) / v_ordered(v_idx - 2);
          v_r5 := (v_ordered(v_idx) - v_ordered(v_idx - 5)) / v_ordered(v_idx - 5);

          v_avg5 := 0;
          FOR k IN 0 .. 4 LOOP
            v_avg5 := v_avg5 + v_ordered(v_idx - k);
          END LOOP;
          v_avg5 := v_avg5 / 5;

          v_avg10 := 0;
          FOR k IN 0 .. 9 LOOP
            v_avg10 := v_avg10 + v_ordered(v_idx - k);
          END LOOP;
          v_avg10 := v_avg10 / 10;

          v_ma5_ratio := v_ordered(v_idx) / v_avg5 - 1;
          v_ma10_ratio := v_ordered(v_idx) / v_avg10 - 1;

          v_mean_r := 0;
          FOR k IN 0 .. 4 LOOP
            v_r_hist(k + 1) := (v_ordered(v_idx - k) - v_ordered(v_idx - k - 1)) / v_ordered(v_idx - k - 1);
            v_mean_r := v_mean_r + v_r_hist(k + 1);
          END LOOP;
          v_mean_r := v_mean_r / 5;

          v_var_r := 0;
          FOR k IN 1 .. 5 LOOP
            v_var_r := v_var_r + POWER(v_r_hist(k) - v_mean_r, 2);
          END LOOP;
          v_vol5 := SQRT(v_var_r / 4);

          EXECUTE IMMEDIATE v_pred_sql INTO v_pred_ret
            USING v_r1, v_r2, v_r5, v_ma5_ratio, v_ma10_ratio, v_vol5;

          v_pred_ret := LEAST(0.15, GREATEST(-0.15, NVL(v_pred_ret, 0)));
          v_next_price := ROUND(v_ordered(v_idx) * (1 + v_pred_ret), 6);
          v_forecast_date := next_forecast_date(v_forecast_date, v_inst_type);

          INSERT INTO ml_results(
            id, training_run_id, instrument_id, result_type, forecast_date, predicted_price
          ) VALUES (
            SYS_GUID(), v_run_id, p_instrument_id, 'PRICE_FORECAST', v_forecast_date, v_next_price
          );

          v_idx := v_idx + 1;
          v_ordered(v_idx) := v_next_price;
        END LOOP;
      END;

      audit_event(v_admin, 'MlForecastTrained', p_instrument_id, v_ticker || ' -> ' || v_final_model);
      COMMIT;
      p_run_id := v_run_id;
    EXCEPTION
      WHEN OTHERS THEN
        IF v_holdout_cur%ISOPEN THEN
          CLOSE v_holdout_cur;
        END IF;
        safe_drop_model(v_eval_model);
        safe_drop_model(v_final_model);
        v_err_msg := SUBSTR(SQLERRM, 1, 450);
        ROLLBACK;
        DECLARE
          v_fail_json JSON_OBJECT_T := JSON_OBJECT_T();
        BEGIN
          v_fail_json.put('error', v_err_msg);
          INSERT INTO ml_training_runs(
            id, model_id, instrument_id, oracle_model_name, trained_at,
            training_rows, train_from, train_to, quality_metrics, status
          ) VALUES (
            v_run_id, v_model_id, p_instrument_id, NULL, SYSTIMESTAMP,
            0, v_min_date, v_max_date, v_fail_json.to_clob(), 'Failed'
          );
          audit_event(v_admin, 'MlForecastFailed', p_instrument_id, SUBSTR(v_err_msg, 1, 200));
          COMMIT;
        EXCEPTION
          WHEN OTHERS THEN NULL;
        END;
        IF SQLCODE = -20763 THEN
          RAISE;
        END IF;
        RAISE_APPLICATION_ERROR(-20763, 'Oracle ML-1 training failed: ' || v_err_msg);
    END;
  END;

  PROCEDURE train_asset_clustering(
    p_token VARCHAR2,
    p_k NUMBER DEFAULT 3,
    p_run_id OUT RAW
  ) IS
    v_admin RAW(16);
    v_k PLS_INTEGER;
    v_eligible_count PLS_INTEGER := 0;
    v_total_instruments PLS_INTEGER := 0;
    v_train_from DATE;
    v_train_to DATE;
    v_model_id RAW(16);
    v_run_id RAW(16);
    v_model_name VARCHAR2(64);
    v_settings DBMS_DATA_MINING.SETTING_LIST;
    v_feature_cte CLOB;
    v_data_query CLOB;
    v_score_sql CLOB;
    v_score_cur SYS_REFCURSOR;
    v_inst_hex VARCHAR2(32);
    v_ticker VARCHAR2(255);
    v_name VARCHAR2(255);
    v_type VARCHAR2(255);
    v_currency VARCHAR2(3);
    v_bars NUMBER;
    v_ann_ret NUMBER;
    v_ann_vol NUMBER;
    v_mdd NUMBER;
    v_avg_move NUMBER;
    v_cluster_id NUMBER;
    v_cluster_dist NUMBER;
    v_dist_sum NUMBER := 0;
    v_scored_cnt PLS_INTEGER := 0;
    v_features_arr JSON_ARRAY_T := JSON_ARRAY_T();
    v_clusters_arr JSON_ARRAY_T := JSON_ARRAY_T();
    v_metrics_json JSON_OBJECT_T := JSON_OBJECT_T();
    v_features_clob CLOB;
    v_metrics_clob CLOB;
    v_feat_obj JSON_OBJECT_T;
    v_cl_obj JSON_OBJECT_T;
    v_cluster_rank PLS_INTEGER := 0;
    v_actual_k PLS_INTEGER := 0;
    v_err_msg VARCHAR2(500);
  BEGIN
    v_admin := require_admin(p_token);
    IF p_k IS NULL OR p_k < 2 OR p_k > 8 OR p_k <> TRUNC(p_k) THEN
      RAISE_APPLICATION_ERROR(-20761, 'Cluster count k must be an integer between 2 and 8');
    END IF;
    v_k := TRUNC(p_k);

    SELECT COUNT(*) INTO v_total_instruments FROM instruments;

    WITH primary_src AS (
      SELECT
        instrument_id,
        source,
        COUNT(DISTINCT TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS daily_bars,
        MIN(TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS min_dt,
        MAX(TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS max_dt,
        ROW_NUMBER() OVER (
          PARTITION BY instrument_id
          ORDER BY COUNT(DISTINCT TRUNC(SYS_EXTRACT_UTC(price_time_utc))) DESC, MAX(price_time_utc) DESC, source ASC
        ) AS src_rn
      FROM asset_prices
      WHERE price > 0
      GROUP BY instrument_id, source
    )
    SELECT COUNT(*), MIN(min_dt), MAX(max_dt)
    INTO v_eligible_count, v_train_from, v_train_to
    FROM primary_src
    WHERE src_rn = 1 AND daily_bars >= 20;

    IF v_eligible_count < v_k THEN
      RAISE_APPLICATION_ERROR(
        -20761,
        'Insufficient instruments with at least 20 daily bars for requested cluster count'
      );
    END IF;

    v_model_id := ensure_ml_model(
      'Oracle K-Means Asset Risk Clustering (ML-3)',
      'ASSET_CLUSTERING',
      'ALGO_KMEANS'
    );
    v_run_id := SYS_GUID();
    v_model_name := 'ML_KM_' || SUBSTR(RAWTOHEX(v_run_id), 1, 16);

    v_settings(DBMS_DATA_MINING.algo_name) := DBMS_DATA_MINING.algo_kmeans;
    v_settings(DBMS_DATA_MINING.clus_num_clusters) := TO_CHAR(v_k);
    v_settings(DBMS_DATA_MINING.prep_auto) := DBMS_DATA_MINING.prep_auto_on;
    v_settings(DBMS_DATA_MINING.kmns_distance) := DBMS_DATA_MINING.kmns_euclidean;
    v_settings(DBMS_DATA_MINING.kmns_random_seed) := '42';
    v_settings(DBMS_DATA_MINING.kmns_details) := DBMS_DATA_MINING.kmns_details_all;
    v_settings(DBMS_DATA_MINING.kmns_min_pct_attr_support) := '0.01';

    v_feature_cte :=
      'WITH primary_src AS (' ||
      '  SELECT instrument_id, source, MAX(TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS max_dt, ' ||
      '    COUNT(DISTINCT TRUNC(SYS_EXTRACT_UTC(price_time_utc))) AS daily_bars, ' ||
      '    ROW_NUMBER() OVER (PARTITION BY instrument_id ORDER BY COUNT(DISTINCT TRUNC(SYS_EXTRACT_UTC(price_time_utc))) DESC, MAX(price_time_utc) DESC, source ASC) AS src_rn ' ||
      '  FROM proxima_owner.asset_prices WHERE price > 0 GROUP BY instrument_id, source ' ||
      '), daily AS (' ||
      '  SELECT p.instrument_id, i.ticker, i.name, i.type, i.currency, ' ||
      '    TRUNC(SYS_EXTRACT_UTC(p.price_time_utc)) AS price_date, p.price AS close_price, ' ||
      '    ROW_NUMBER() OVER (PARTITION BY p.instrument_id, TRUNC(SYS_EXTRACT_UTC(p.price_time_utc)) ORDER BY p.price_time_utc DESC) AS day_rn ' ||
      '  FROM proxima_owner.asset_prices p ' ||
      '  JOIN primary_src s ON s.instrument_id = p.instrument_id AND s.source = p.source AND s.src_rn = 1 AND s.daily_bars >= 20 ' ||
      '  JOIN proxima_owner.instruments i ON i.id = p.instrument_id ' ||
      '  WHERE p.price > 0 AND TRUNC(SYS_EXTRACT_UTC(p.price_time_utc)) >= s.max_dt - 365 ' ||
      '), clean_daily AS (' ||
      '  SELECT instrument_id, ticker, name, type, currency, price_date, close_price, ' ||
      '    LAG(close_price) OVER (PARTITION BY instrument_id ORDER BY price_date ASC) AS prev_close, ' ||
      '    MAX(close_price) OVER (PARTITION BY instrument_id ORDER BY price_date ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS peak_close ' ||
      '  FROM daily WHERE day_rn = 1 ' ||
      '), stats AS (' ||
      '  SELECT instrument_id, MAX(ticker) AS ticker, MAX(name) AS name, MAX(type) AS inst_type, MAX(currency) AS currency, ' ||
      '    COUNT(*) AS bars_count, ' ||
      '    CASE WHEN MAX(type) = ''Cryptocurrency'' THEN 365 ELSE 252 END AS ppy, ' ||
      '    AVG(CASE WHEN prev_close > 0 THEN (close_price - prev_close) / prev_close END) AS mean_ret, ' ||
      '    NVL(STDDEV(CASE WHEN prev_close > 0 THEN (close_price - prev_close) / prev_close END), 0) AS std_ret, ' ||
      '    MAX(CASE WHEN peak_close > 0 THEN (peak_close - close_price) / peak_close ELSE 0 END) AS max_dd, ' ||
      '    NVL(AVG(CASE WHEN prev_close > 0 THEN ABS((close_price - prev_close) / prev_close) END), 0) AS avg_abs_ret ' ||
      '  FROM clean_daily GROUP BY instrument_id HAVING COUNT(*) >= 20 ' ||
      '), features AS (' ||
      '  SELECT RAWTOHEX(instrument_id) AS case_id, ticker, name, inst_type, currency, bars_count, ' ||
      '    NVL(mean_ret, 0) * ppy * 100 AS annual_return_percent, ' ||
      '    std_ret * SQRT(ppy) * 100 AS annual_volatility_percent, ' ||
      '    max_dd * 100 AS max_drawdown_percent, ' ||
      '    avg_abs_ret * 100 AS avg_daily_move_percent ' ||
      '  FROM stats ' ||
      ') ';

    v_data_query :=
      v_feature_cte ||
      'SELECT case_id, annual_return_percent, annual_volatility_percent, max_drawdown_percent, avg_daily_move_percent FROM features';

    BEGIN
      safe_drop_model(v_model_name);
      DBMS_DATA_MINING.CREATE_MODEL2(
        model_name          => v_model_name,
        mining_function     => DBMS_DATA_MINING.clustering,
        data_query          => v_data_query,
        set_list            => v_settings,
        case_id_column_name => 'CASE_ID'
      );

      INSERT INTO ml_training_runs(
        id, model_id, instrument_id, oracle_model_name, trained_at,
        training_rows, train_from, train_to, quality_metrics, status
      ) VALUES (
        v_run_id, v_model_id, NULL, v_model_name, SYSTIMESTAMP,
        v_eligible_count, v_train_from, v_train_to, JSON_OBJECT('status' VALUE 'scoring' RETURNING CLOB), 'Running'
      );

      v_score_sql :=
        v_feature_cte ||
        'SELECT case_id, ticker, name, inst_type, currency, bars_count, ' ||
        '  ROUND(annual_return_percent, 4), ROUND(annual_volatility_percent, 4), ' ||
        '  ROUND(max_drawdown_percent, 4), ROUND(avg_daily_move_percent, 4), ' ||
        '  CLUSTER_ID("' || v_model_name || '" USING annual_return_percent, annual_volatility_percent, max_drawdown_percent, avg_daily_move_percent) AS cluster_id, ' ||
        '  ROUND(CLUSTER_DISTANCE("' || v_model_name || '" USING annual_return_percent, annual_volatility_percent, max_drawdown_percent, avg_daily_move_percent), 6) AS cluster_distance ' ||
        'FROM features ORDER BY cluster_id ASC, annual_volatility_percent ASC, ticker ASC';

      OPEN v_score_cur FOR v_score_sql;
      LOOP
        FETCH v_score_cur INTO
          v_inst_hex, v_ticker, v_name, v_type, v_currency, v_bars,
          v_ann_ret, v_ann_vol, v_mdd, v_avg_move, v_cluster_id, v_cluster_dist;
        EXIT WHEN v_score_cur%NOTFOUND;

        v_scored_cnt := v_scored_cnt + 1;
        v_dist_sum := v_dist_sum + NVL(v_cluster_dist, 0);

        INSERT INTO ml_results(
          id, training_run_id, instrument_id, result_type, cluster_id, cluster_distance
        ) VALUES (
          SYS_GUID(), v_run_id, HEXTORAW(v_inst_hex), 'ASSET_CLUSTER', v_cluster_id, v_cluster_dist
        );

        v_feat_obj := JSON_OBJECT_T();
        v_feat_obj.put('instrument_id', v_inst_hex);
        v_feat_obj.put('ticker', v_ticker);
        v_feat_obj.put('name', v_name);
        v_feat_obj.put('instrument_type', v_type);
        v_feat_obj.put('currency', v_currency);
        v_feat_obj.put('bars_count', v_bars);
        v_feat_obj.put('cluster_id', v_cluster_id);
        v_feat_obj.put('cluster_distance', v_cluster_dist);
        v_feat_obj.put('annual_return_percent', v_ann_ret);
        v_feat_obj.put('annual_volatility_percent', v_ann_vol);
        v_feat_obj.put('max_drawdown_percent', v_mdd);
        v_feat_obj.put('avg_daily_move_percent', v_avg_move);
        v_features_arr.append(v_feat_obj);
      END LOOP;
      CLOSE v_score_cur;

      -- формируем сводку профилей кластеров от наименее волатильного к наиболее агрессивному
      v_features_clob := v_features_arr.to_clob();
      FOR c IN (
        SELECT
          cluster_id,
          COUNT(*) AS member_count,
          ROUND(AVG(annual_return_percent), 2) AS avg_ret,
          ROUND(AVG(annual_volatility_percent), 2) AS avg_vol,
          ROUND(AVG(max_drawdown_percent), 2) AS avg_mdd
        FROM (
          SELECT
            jt.cluster_id,
            jt.annual_return_percent,
            jt.annual_volatility_percent,
            jt.max_drawdown_percent
          FROM JSON_TABLE(
            v_features_clob, '$[*]'
            COLUMNS (
              cluster_id NUMBER PATH '$.cluster_id',
              annual_return_percent NUMBER PATH '$.annual_return_percent',
              annual_volatility_percent NUMBER PATH '$.annual_volatility_percent',
              max_drawdown_percent NUMBER PATH '$.max_drawdown_percent'
            )
          ) jt
        )
        GROUP BY cluster_id
        ORDER BY avg_vol ASC, cluster_id ASC
      ) LOOP
        v_cluster_rank := v_cluster_rank + 1;
        v_actual_k := v_actual_k + 1;
        v_cl_obj := JSON_OBJECT_T();
        v_cl_obj.put('cluster_id', c.cluster_id);
        v_cl_obj.put('rank', v_cluster_rank);
        v_cl_obj.put('member_count', c.member_count);
        v_cl_obj.put('avg_annual_return_percent', c.avg_ret);
        v_cl_obj.put('avg_annual_volatility_percent', c.avg_vol);
        v_cl_obj.put('avg_max_drawdown_percent', c.avg_mdd);
        v_cl_obj.put(
          'profile_label',
          CASE
            WHEN c.avg_vol < 18 THEN 'Низкая волатильность'
            WHEN c.avg_vol < 40 THEN 'Умеренный риск'
            ELSE 'Высокая волатильность'
          END
        );
        v_clusters_arr.append(v_cl_obj);
      END LOOP;

      v_metrics_json.put('algorithm', 'ALGO_KMEANS');
      v_metrics_json.put('distance_metric', 'KMNS_EUCLIDEAN');
      v_metrics_json.put('requested_k', v_k);
      v_metrics_json.put('actual_clusters_count', v_actual_k);
      v_metrics_json.put('eligible_instruments', v_scored_cnt);
      v_metrics_json.put('skipped_instruments', GREATEST(0, v_total_instruments - v_scored_cnt));
      v_metrics_json.put('avg_cluster_distance', CASE WHEN v_scored_cnt > 0 THEN ROUND(v_dist_sum / v_scored_cnt, 4) ELSE 0 END);
      v_metrics_json.put('clusters', v_clusters_arr);
      v_metrics_json.put('instrument_features', v_features_arr);
      v_metrics_clob := v_metrics_json.to_clob();

      UPDATE ml_training_runs
      SET status = 'Completed',
          quality_metrics = v_metrics_clob
      WHERE id = v_run_id;

      audit_event(v_admin, 'MlClusteringTrained', v_run_id, 'k=' || v_k || ', instruments=' || v_scored_cnt);
      COMMIT;
      p_run_id := v_run_id;
    EXCEPTION
      WHEN OTHERS THEN
        IF v_score_cur%ISOPEN THEN
          CLOSE v_score_cur;
        END IF;
        safe_drop_model(v_model_name);
        v_err_msg := SUBSTR(SQLERRM, 1, 450);
        ROLLBACK;
        DECLARE
          v_fail_json JSON_OBJECT_T := JSON_OBJECT_T();
          v_fail_clob CLOB;
        BEGIN
          v_fail_json.put('error', v_err_msg);
          v_fail_json.put('requested_k', v_k);
          v_fail_clob := v_fail_json.to_clob();
          INSERT INTO ml_training_runs(
            id, model_id, instrument_id, oracle_model_name, trained_at,
            training_rows, train_from, train_to, quality_metrics, status
          ) VALUES (
            v_run_id, v_model_id, NULL, NULL, SYSTIMESTAMP,
            0, v_train_from, v_train_to, v_fail_clob, 'Failed'
          );
          audit_event(v_admin, 'MlClusteringFailed', NULL, SUBSTR(v_err_msg, 1, 200));
          COMMIT;
        EXCEPTION
          WHEN OTHERS THEN NULL;
        END;
        RAISE_APPLICATION_ERROR(-20763, 'Oracle ML-3 clustering failed: ' || v_err_msg);
    END;
  END;

  PROCEDURE list_latest_forecasts(p_token VARCHAR2, p_result OUT SYS_REFCURSOR) IS
    v_user_id RAW(16);
  BEGIN
    v_user_id := pkg_auth.require_user(p_token);
    OPEN p_result FOR
      WITH latest_runs AS (
        SELECT
          r.id AS run_id,
          r.instrument_id,
          r.oracle_model_name,
          r.trained_at,
          r.training_rows,
          r.train_from,
          r.train_to,
          r.quality_metrics,
          ROW_NUMBER() OVER (PARTITION BY r.instrument_id ORDER BY r.trained_at DESC, r.id DESC) AS rn
        FROM ml_training_runs r
        JOIN ml_models m ON m.id = r.model_id
        WHERE m.task_type = 'PRICE_FORECAST' AND r.status = 'Completed'
      ),
      forecast_agg AS (
        SELECT
          training_run_id,
          MIN(forecast_date) AS first_forecast_date,
          MAX(forecast_date) AS last_forecast_date,
          MAX(predicted_price) KEEP (DENSE_RANK LAST ORDER BY forecast_date ASC) AS last_predicted_price
        FROM ml_results
        WHERE result_type = 'PRICE_FORECAST'
        GROUP BY training_run_id
      )
      SELECT
        RAWTOHEX(lr.run_id) AS run_id,
        RAWTOHEX(i.id) AS instrument_id,
        i.ticker,
        i.name AS instrument_name,
        i.type AS instrument_type,
        i.currency,
        lr.oracle_model_name,
        lr.trained_at,
        lr.training_rows,
        lr.train_from,
        lr.train_to,
        lr.quality_metrics,
        fa.first_forecast_date,
        fa.last_forecast_date,
        fa.last_predicted_price
      FROM latest_runs lr
      JOIN instruments i ON i.id = lr.instrument_id
      LEFT JOIN forecast_agg fa ON fa.training_run_id = lr.run_id
      WHERE lr.rn = 1
      ORDER BY lr.trained_at DESC, i.ticker ASC;
  END;

  PROCEDURE get_instrument_forecast(
    p_token VARCHAR2,
    p_instrument_id RAW,
    p_result OUT CLOB
  ) IS
    v_user_id RAW(16);
    v_ticker instruments.ticker%TYPE;
    v_name instruments.name%TYPE;
    v_type instruments.type%TYPE;
    v_currency instruments.currency%TYPE;
    v_run_id RAW(16);
    v_oracle_model_name ml_training_runs.oracle_model_name%TYPE;
    v_trained_at ml_training_runs.trained_at%TYPE;
    v_training_rows NUMBER;
    v_train_from DATE;
    v_train_to DATE;
    v_quality_clob CLOB;
    v_root JSON_OBJECT_T := JSON_OBJECT_T();
    v_inst_obj JSON_OBJECT_T := JSON_OBJECT_T();
    v_run_obj JSON_OBJECT_T := JSON_OBJECT_T();
    v_hist_arr JSON_ARRAY_T := JSON_ARRAY_T();
    v_fc_arr JSON_ARRAY_T := JSON_ARRAY_T();
    v_item JSON_OBJECT_T;
    v_source VARCHAR2(255);
  BEGIN
    v_user_id := pkg_auth.require_user(p_token);
    IF p_instrument_id IS NULL THEN
      RAISE_APPLICATION_ERROR(-20762, 'Instrument not found');
    END IF;

    BEGIN
      SELECT ticker, name, type, currency
      INTO v_ticker, v_name, v_type, v_currency
      FROM instruments WHERE id = p_instrument_id;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        RAISE_APPLICATION_ERROR(-20762, 'Instrument not found');
    END;

    v_inst_obj.put('instrument_id', RAWTOHEX(p_instrument_id));
    v_inst_obj.put('ticker', v_ticker);
    v_inst_obj.put('name', v_name);
    v_inst_obj.put('instrument_type', v_type);
    v_inst_obj.put('currency', v_currency);
    v_root.put('instrument', v_inst_obj);

    BEGIN
      SELECT r.id, r.oracle_model_name, r.trained_at, r.training_rows, r.train_from, r.train_to, r.quality_metrics
      INTO v_run_id, v_oracle_model_name, v_trained_at, v_training_rows, v_train_from, v_train_to, v_quality_clob
      FROM ml_training_runs r
      JOIN ml_models m ON m.id = r.model_id
      WHERE r.instrument_id = p_instrument_id
        AND m.task_type = 'PRICE_FORECAST'
        AND r.status = 'Completed'
      ORDER BY r.trained_at DESC, r.id DESC
      FETCH FIRST 1 ROWS ONLY;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        v_run_id := NULL;
    END;

    IF v_run_id IS NULL THEN
      v_root.put('status', 'NOT_TRAINED');
      v_root.put_null('run');
      v_root.put('history', v_hist_arr);
      v_root.put('forecast', v_fc_arr);
      p_result := v_root.to_clob();
      RETURN;
    END IF;

    v_run_obj.put('run_id', RAWTOHEX(v_run_id));
    v_run_obj.put('oracle_model_name', v_oracle_model_name);
    v_run_obj.put('trained_at', TO_CHAR(SYS_EXTRACT_UTC(v_trained_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
    v_run_obj.put('training_rows', v_training_rows);
    v_run_obj.put('train_from', TO_CHAR(v_train_from, 'YYYY-MM-DD'));
    v_run_obj.put('train_to', TO_CHAR(v_train_to, 'YYYY-MM-DD'));
    IF v_quality_clob IS NOT NULL THEN
      v_run_obj.put('quality_metrics', JSON_OBJECT_T.parse(v_quality_clob));
      v_source := JSON_OBJECT_T.parse(v_quality_clob).get_String('source');
    END IF;

    FOR h IN (
      SELECT price_date, close_price
      FROM (
        SELECT price_date, close_price
        FROM (
          SELECT
            TRUNC(SYS_EXTRACT_UTC(price_time_utc)) AS price_date,
            price AS close_price,
            ROW_NUMBER() OVER (PARTITION BY TRUNC(SYS_EXTRACT_UTC(price_time_utc)) ORDER BY price_time_utc DESC) AS day_rn
          FROM asset_prices
          WHERE instrument_id = p_instrument_id
            AND price > 0
            AND (v_source IS NULL OR source = v_source)
            AND (v_train_to IS NULL OR TRUNC(SYS_EXTRACT_UTC(price_time_utc)) <= v_train_to)
        )
        WHERE day_rn = 1
        ORDER BY price_date DESC
        FETCH FIRST 30 ROWS ONLY
      )
      ORDER BY price_date ASC
    ) LOOP
      v_item := JSON_OBJECT_T();
      v_item.put('price_date', TO_CHAR(h.price_date, 'YYYY-MM-DD'));
      v_item.put('close_price', ROUND(h.close_price, 6));
      v_hist_arr.append(v_item);
    END LOOP;

    FOR f IN (
      SELECT forecast_date, predicted_price
      FROM ml_results
      WHERE training_run_id = v_run_id AND result_type = 'PRICE_FORECAST'
      ORDER BY forecast_date ASC
    ) LOOP
      v_item := JSON_OBJECT_T();
      v_item.put('forecast_date', TO_CHAR(f.forecast_date, 'YYYY-MM-DD'));
      v_item.put('predicted_price', ROUND(f.predicted_price, 6));
      v_fc_arr.append(v_item);
    END LOOP;

    v_root.put('status', 'READY');
    v_root.put('run', v_run_obj);
    v_root.put('history', v_hist_arr);
    v_root.put('forecast', v_fc_arr);
    p_result := v_root.to_clob();
  END;

  PROCEDURE get_latest_clustering(p_token VARCHAR2, p_result OUT CLOB) IS
    v_user_id RAW(16);
    v_run_id RAW(16);
    v_oracle_model_name ml_training_runs.oracle_model_name%TYPE;
    v_trained_at ml_training_runs.trained_at%TYPE;
    v_training_rows NUMBER;
    v_train_from DATE;
    v_train_to DATE;
    v_quality_clob CLOB;
    v_root JSON_OBJECT_T := JSON_OBJECT_T();
    v_run_obj JSON_OBJECT_T := JSON_OBJECT_T();
    v_qm_obj JSON_OBJECT_T;
    v_clusters_arr JSON_ARRAY_T := JSON_ARRAY_T();
    v_members_arr JSON_ARRAY_T := JSON_ARRAY_T();
  BEGIN
    v_user_id := pkg_auth.require_user(p_token);

    BEGIN
      SELECT r.id, r.oracle_model_name, r.trained_at, r.training_rows, r.train_from, r.train_to, r.quality_metrics
      INTO v_run_id, v_oracle_model_name, v_trained_at, v_training_rows, v_train_from, v_train_to, v_quality_clob
      FROM ml_training_runs r
      JOIN ml_models m ON m.id = r.model_id
      WHERE m.task_type = 'ASSET_CLUSTERING'
        AND r.status = 'Completed'
      ORDER BY r.trained_at DESC, r.id DESC
      FETCH FIRST 1 ROWS ONLY;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        v_run_id := NULL;
    END;

    IF v_run_id IS NULL THEN
      v_root.put('status', 'NOT_TRAINED');
      v_root.put_null('run');
      v_root.put('clusters', v_clusters_arr);
      v_root.put('members', v_members_arr);
      p_result := v_root.to_clob();
      RETURN;
    END IF;

    v_qm_obj := JSON_OBJECT_T.parse(v_quality_clob);
    v_run_obj.put('run_id', RAWTOHEX(v_run_id));
    v_run_obj.put('oracle_model_name', v_oracle_model_name);
    v_run_obj.put('trained_at', TO_CHAR(SYS_EXTRACT_UTC(v_trained_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
    v_run_obj.put('training_rows', v_training_rows);
    v_run_obj.put('train_from', TO_CHAR(v_train_from, 'YYYY-MM-DD'));
    v_run_obj.put('train_to', TO_CHAR(v_train_to, 'YYYY-MM-DD'));
    v_run_obj.put('requested_k', v_qm_obj.get_Number('requested_k'));
    v_run_obj.put('actual_clusters_count', v_qm_obj.get_Number('actual_clusters_count'));
    v_run_obj.put('eligible_instruments', v_qm_obj.get_Number('eligible_instruments'));
    v_run_obj.put('skipped_instruments', v_qm_obj.get_Number('skipped_instruments'));
    v_run_obj.put('avg_cluster_distance', v_qm_obj.get_Number('avg_cluster_distance'));

    IF v_qm_obj.has('clusters') THEN
      v_clusters_arr := v_qm_obj.get_Array('clusters');
    END IF;
    IF v_qm_obj.has('instrument_features') THEN
      v_members_arr := v_qm_obj.get_Array('instrument_features');
    END IF;

    v_root.put('status', 'READY');
    v_root.put('run', v_run_obj);
    v_root.put('clusters', v_clusters_arr);
    v_root.put('members', v_members_arr);
    p_result := v_root.to_clob();
  END;
END pkg_ml;
/

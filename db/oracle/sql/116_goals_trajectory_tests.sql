WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
ALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;
DECLARE
  user_a RAW(16):=SYS_GUID();
  user_b RAW(16):=SYS_GUID();
  admin_id RAW(16):=SYS_GUID();
  token_a VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  token_b VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  token_admin VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  portfolio_a RAW(16):=SYS_GUID();
  goal_id RAW(16);
  cursor_value SYS_REFCURSOR;
  summary_cursor SYS_REFCURSOR;
  code_value NUMBER;

  month_idx NUMBER;
  contributed_val NUMBER;
  projected_val NUMBER;
  target_val NUMBER;
  reached_val NUMBER;

  row_count NUMBER;
  first_month NUMBER;
  last_month NUMBER;
  last_projected NUMBER;
  prev_projected NUMBER;
  reached_zero_seen BOOLEAN;
  reached_one_seen BOOLEAN;

  s_months NUMBER; s_capital NUMBER; s_contrib NUMBER; s_annual NUMBER; s_monthly NUMBER;
  s_projected NUMBER; s_target NUMBER; s_currency VARCHAR2(3); s_reached NUMBER;

  PROCEDURE check_true(p_value BOOLEAN, p_name VARCHAR2) IS
  BEGIN
    IF p_value IS NULL OR NOT p_value THEN
      RAISE_APPLICATION_ERROR(-20991, p_name);
    END IF;
    DBMS_OUTPUT.PUT_LINE('PASS ' || p_name);
  END;

  PROCEDURE fixture_user(p_user RAW, p_role VARCHAR2, p_token VARCHAR2) IS
  BEGIN
    INSERT INTO users(id, login, display_name, role, password_hash, account_status)
      VALUES(p_user, 'gt_' || RAWTOHEX(p_user), 'Goals trajectory fixture', p_role, 'unusable-fixture-password', 'Active');
    INSERT INTO auth_sessions(user_id, token_hash, expires_at)
      VALUES(p_user, DBMS_CRYPTO.HASH(HEXTORAW(p_token), DBMS_CRYPTO.HASH_SH256), SYSTIMESTAMP + INTERVAL '1' HOUR);
  END;

  PROCEDURE reject_case(p_case PLS_INTEGER, p_expected NUMBER, p_name VARCHAR2) IS
  BEGIN
    code_value := 0;
    BEGIN
      CASE p_case
        WHEN 1 THEN pkg_workspace.project_goal_trajectory(token_a, goal_id, 100, -1, cursor_value);
        WHEN 2 THEN pkg_workspace.project_goal_trajectory(token_a, goal_id, 100, 1201, cursor_value);
        WHEN 3 THEN pkg_workspace.project_goal_trajectory(token_a, goal_id, 100, 1.5, cursor_value);
        WHEN 4 THEN pkg_workspace.project_goal_trajectory(token_a, goal_id, -1, 12, cursor_value);
        WHEN 5 THEN pkg_workspace.project_goal_trajectory(token_admin, goal_id, 100, 12, cursor_value);
        WHEN 6 THEN pkg_workspace.project_goal_trajectory(token_b, goal_id, 100, 12, cursor_value);
        WHEN 7 THEN
          goal_id := NULL;
          pkg_workspace.save_goal(token_a, portfolio_a, goal_id, 'Overflow', 1000, 'USD', 100, 999999, NULL);
          pkg_workspace.project_goal_trajectory(token_a, goal_id, 1000, 1200, cursor_value);
      END CASE;
    EXCEPTION WHEN OTHERS THEN
      code_value := SQLCODE;
    END;
    check_true(code_value = p_expected, p_name);
  END;
BEGIN
  SAVEPOINT goal_traj_fixtures;
  fixture_user(user_a, 'PrivateInvestor', token_a);
  fixture_user(user_b, 'FinancialConsultant', token_b);
  fixture_user(admin_id, 'Admin', token_admin);
  INSERT INTO portfolios(id, owner_user_id, name, base_currency) VALUES(portfolio_a, user_a, 'Портфель целей', 'USD');

  -- 1. нулевой горизонт и нулевая ставка
  goal_id := NULL;
  pkg_workspace.save_goal(token_a, portfolio_a, goal_id, 'Резерв', 5000, 'USD', 200, 0, NULL);

  pkg_workspace.project_goal_trajectory(token_a, goal_id, 1500, 0, cursor_value);
  FETCH cursor_value INTO month_idx, contributed_val, projected_val, target_val, reached_val;
  check_true(cursor_value%FOUND AND month_idx = 0 AND contributed_val = 1500 AND projected_val = 1500 AND reached_val = 0, 'traj_zero_months_single_point');
  FETCH cursor_value INTO month_idx, contributed_val, projected_val, target_val, reached_val;
  check_true(cursor_value%NOTFOUND, 'traj_zero_months_only_one_row');
  CLOSE cursor_value;

  pkg_workspace.project_goal_trajectory(token_a, goal_id, 1000, 12, cursor_value);
  row_count := 0;
  LOOP
    FETCH cursor_value INTO month_idx, contributed_val, projected_val, target_val, reached_val;
    EXIT WHEN cursor_value%NOTFOUND;
    row_count := row_count + 1;
    last_month := month_idx;
    last_projected := projected_val;
    check_true(ABS(projected_val - contributed_val) < 1e-6, 'traj_zero_rate_linear_' || month_idx);
  END LOOP;
  CLOSE cursor_value;
  check_true(row_count = 13 AND last_month = 12 AND last_projected = 3400, 'traj_zero_rate_endpoint_matches');

  -- 2. положительная доходность 12%, 24 месяца + сверка с project_goal и смена target_reached
  pkg_workspace.save_goal(token_a, portfolio_a, goal_id, 'Накопление', 3500, 'USD', 100, 12, NULL);
  pkg_workspace.project_goal(token_a, goal_id, 1000, 24, summary_cursor);
  FETCH summary_cursor INTO s_months, s_capital, s_contrib, s_annual, s_monthly, s_projected, s_target, s_currency, s_reached;
  CLOSE summary_cursor;

  pkg_workspace.project_goal_trajectory(token_a, goal_id, 1000, 24, cursor_value);
  row_count := 0;
  prev_projected := -1;
  reached_zero_seen := FALSE;
  reached_one_seen := FALSE;
  LOOP
    FETCH cursor_value INTO month_idx, contributed_val, projected_val, target_val, reached_val;
    EXIT WHEN cursor_value%NOTFOUND;
    row_count := row_count + 1;
    IF row_count = 1 THEN first_month := month_idx; END IF;
    check_true(projected_val >= prev_projected, 'traj_monotonic_' || month_idx);
    prev_projected := projected_val;
    last_month := month_idx;
    last_projected := projected_val;
    IF reached_val = 0 THEN reached_zero_seen := TRUE; END IF;
    IF reached_val = 1 THEN reached_one_seen := TRUE; END IF;
  END LOOP;
  CLOSE cursor_value;
  check_true(row_count = 25 AND first_month = 0 AND last_month = 24
    AND ABS(last_projected - s_projected) < 1e-6
    AND reached_zero_seen AND reached_one_seen, 'traj_positive_rate_matches_project_goal');

  -- 3. длинный горизонт 120 месяцев -> шаг 3 (41 точка), крайние точки 0 и 120
  pkg_workspace.project_goal(token_a, goal_id, 1000, 120, summary_cursor);
  FETCH summary_cursor INTO s_months, s_capital, s_contrib, s_annual, s_monthly, s_projected, s_target, s_currency, s_reached;
  CLOSE summary_cursor;

  pkg_workspace.project_goal_trajectory(token_a, goal_id, 1000, 120, cursor_value);
  row_count := 0;
  LOOP
    FETCH cursor_value INTO month_idx, contributed_val, projected_val, target_val, reached_val;
    EXIT WHEN cursor_value%NOTFOUND;
    row_count := row_count + 1;
    IF row_count = 1 THEN first_month := month_idx; END IF;
    last_month := month_idx;
    last_projected := projected_val;
  END LOOP;
  CLOSE cursor_value;
  check_true(row_count = 41 AND first_month = 0 AND last_month = 120
    AND ABS(last_projected - s_projected) < 1e-6, 'traj_120m_sampled_matches_project_goal');

  -- 4. отрицательная доходность -10%, 12 месяцев
  pkg_workspace.save_goal(token_a, portfolio_a, goal_id, 'Стресс', 1000, 'USD', 0, -10, NULL);
  pkg_workspace.project_goal_trajectory(token_a, goal_id, 1000, 12, cursor_value);
  LOOP
    FETCH cursor_value INTO month_idx, contributed_val, projected_val, target_val, reached_val;
    EXIT WHEN cursor_value%NOTFOUND;
    last_projected := projected_val;
  END LOOP;
  CLOSE cursor_value;
  check_true(ABS(last_projected - 900) < 1e-6, 'traj_negative_rate_12m');

  -- 5. отказы валидации и доступа
  reject_case(1, -20602, 'traj_rejects_negative_months');
  reject_case(2, -20602, 'traj_rejects_months_over_1200');
  reject_case(3, -20602, 'traj_rejects_fractional_months');
  reject_case(4, -20602, 'traj_rejects_negative_capital');
  reject_case(5, -20600, 'traj_rejects_admin');
  reject_case(6, -20601, 'traj_rejects_foreign_owner');
  reject_case(7, -20602, 'traj_rejects_numeric_overflow');

  ROLLBACK TO goal_traj_fixtures;
  DBMS_OUTPUT.PUT_LINE('ALL 116_goals_trajectory_tests PASSED');
END;
/

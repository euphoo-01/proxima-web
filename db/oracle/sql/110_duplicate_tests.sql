WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
SET SERVEROUTPUT ON
SET DEFINE OFF
DECLARE
  user_id_value RAW(16):=SYS_GUID();
  other_user_id RAW(16):=SYS_GUID();
  instrument_id_value RAW(16):=SYS_GUID();
  token_value VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  other_token VARCHAR2(64):=RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32));
  p1 RAW(16); p2 RAW(16);
  batch_a RAW(16); batch_b RAW(16); batch_c RAW(16);
  ticker_value VARCHAR2(40):='DUP_'||SUBSTR(RAWTOHEX(SYS_GUID()),1,12);
  c_header VARCHAR2(200):='trade_date,ticker,name,type,quantity,price,currency,fee,amount,operation_order';
  csv_a CLOB; csv_b CLOB;
  groups_json CLOB; summary_json CLOB;
  groups_obj JSON_OBJECT_T; groups_arr JSON_ARRAY_T;
  summary_obj JSON_OBJECT_T;
  t1 RAW(16); t2 RAW(16); t3 RAW(16);
  t1_hex VARCHAR2(32); t2_hex VARCHAR2(32); t3_hex VARCHAR2(32);
  p_a RAW(16); p_b RAW(16); p_c RAW(16); p_d RAW(16);
  pa_hex VARCHAR2(32); pb_hex VARCHAR2(32); pc_hex VARCHAR2(32); pd_hex VARCHAR2(32);
  n NUMBER; qty_val NUMBER; cash_val NUMBER;
  decisions_payload CLOB;
  PROCEDURE assert_true(p_value BOOLEAN,p_name VARCHAR2) IS
  BEGIN
    IF p_value IS NULL OR NOT p_value THEN RAISE_APPLICATION_ERROR(-20690,p_name); END IF;
    DBMS_OUTPUT.PUT_LINE('PASS '||p_name);
  END;
  FUNCTION read_bool(p_obj JSON_OBJECT_T,p_key VARCHAR2) RETURN BOOLEAN IS
  BEGIN
    RETURN p_obj.get_boolean(p_key);
  END;
BEGIN
  SAVEPOINT dup_fixture;
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(user_id_value,'dup_'||LOWER(RAWTOHEX(user_id_value)),'Duplicate fixture','PrivateInvestor','fixture-not-a-password-hash','Active');
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(other_user_id,'dup_other_'||LOWER(RAWTOHEX(other_user_id)),'Other investor','PrivateInvestor','fixture-not-a-password-hash','Active');
  INSERT INTO auth_sessions(id,user_id,token_hash,created_at,expires_at)
    VALUES(SYS_GUID(),user_id_value,DBMS_CRYPTO.HASH(HEXTORAW(token_value),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP,SYSTIMESTAMP+INTERVAL '1' HOUR);
  INSERT INTO auth_sessions(id,user_id,token_hash,created_at,expires_at)
    VALUES(SYS_GUID(),other_user_id,DBMS_CRYPTO.HASH(HEXTORAW(other_token),DBMS_CRYPTO.HASH_SH256),SYSTIMESTAMP,SYSTIMESTAMP+INTERVAL '1' HOUR);
  INSERT INTO instruments(id,ticker,name,type,currency)
    VALUES(instrument_id_value,ticker_value,'Duplicate Instrument','Stock','USD');

  -- 1. Два разных файла с одинаковой ценой и количеством импортируются без автоудаления
  pkg_portfolios.create_portfolio(token_value,'Dup Portfolio One','USD',NULL,NULL,p1);
  csv_a:=c_header||CHR(13)||CHR(10)||
    '2024-02-01T00:00:00Z,,,Deposit,0,0,USD,0,10000,0'||CHR(13)||CHR(10)||
    '2024-02-02T10:00:00Z,'||ticker_value||',Leg A,Buy,5,100,USD,1,500,0'||CHR(13)||CHR(10);
  csv_b:=c_header||CHR(13)||CHR(10)||
    '2024-02-02T12:00:00Z,'||ticker_value||',Leg B,Buy,5,100,USD,1,500,0'||CHR(13)||CHR(10);

  pkg_csv.preview(token_value,p1,'file-a.csv',csv_a,batch_a);
  pkg_csv.validate_batch(token_value,batch_a);
  pkg_csv.commit_batch(token_value,batch_a);

  BEGIN
    pkg_csv.preview(token_value,p1,'file-a-copy.csv',csv_a,batch_c);
    RAISE_APPLICATION_ERROR(-20691,'duplicate_file_hash_accepted');
  EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-20601 THEN RAISE; END IF; END;

  pkg_csv.preview(token_value,p1,'file-b.csv',csv_b,batch_b);
  pkg_csv.validate_batch(token_value,batch_b);
  pkg_csv.commit_batch(token_value,batch_b);

  SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=p1 AND type='Buy';
  assert_true(n=2,'same_price_qty_not_auto_deleted_and_distinguished_from_file_repeat');

  pkg_duplicates.list_groups(token_value,p1,groups_json);
  groups_obj:=JSON_OBJECT_T.parse(groups_json);
  groups_arr:=groups_obj.get_array('groups');
  assert_true(groups_arr.get_size=1,'distinct_files_surface_one_candidate_group');

  SELECT RAWTOHEX(id) INTO t1_hex FROM transactions WHERE portfolio_id=p1 AND import_batch_id=batch_a AND type='Buy';
  SELECT RAWTOHEX(id) INTO t2_hex FROM transactions WHERE portfolio_id=p1 AND import_batch_id=batch_b AND type='Buy';

  -- 2. Подтверждение реальной пары отдельных сделок сохраняет обе и больше не помечает повторно
  decisions_payload:='{"decisions":[{"action":"keep_all_distinct","member_ids":["'||t1_hex||'","'||t2_hex||'"]}]}';
  pkg_duplicates.preview_resolution(token_value,p1,decisions_payload,summary_json);
  summary_obj:=JSON_OBJECT_T.parse(summary_json);
  assert_true(read_bool(summary_obj,'can_apply') AND NOT read_bool(summary_obj,'applied')
    AND summary_obj.get_number('removed_count')=0 AND summary_obj.get_number('confirmed_distinct_count')=1,
    'keep_all_distinct_preview_succeeds_without_writes');

  pkg_duplicates.apply_resolution(token_value,p1,decisions_payload,summary_json);
  summary_obj:=JSON_OBJECT_T.parse(summary_json);
  assert_true(read_bool(summary_obj,'applied') AND summary_obj.get_number('confirmed_distinct_count')=1,
    'keep_all_distinct_applies');

  SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=p1 AND type='Buy';
  assert_true(n=2,'real_identical_pair_both_transactions_retained');

  pkg_duplicates.list_groups(token_value,p1,groups_json);
  groups_arr:=JSON_OBJECT_T.parse(groups_json).get_array('groups');
  assert_true(groups_arr.get_size=0,'real_identical_pair_confirmed_distinct_not_flagged_again');

  -- 3. Пересекающиеся группы, отказ конфликта и консистентное исключение с пересчётом
  pkg_portfolios.create_portfolio(token_value,'Dup Portfolio Overlap','USD',NULL,NULL,p2);
  pkg_portfolios.post_cash(token_value,p2,'Deposit',TIMESTAMP '2024-03-01 00:00:00 +00:00',10000,'USD',0,t1,0);
  pkg_portfolios.post_trade(token_value,p2,instrument_id_value,'Buy',TIMESTAMP '2024-03-02 00:00:00 +00:00',10,100,1,t1,0);
  pkg_portfolios.post_trade(token_value,p2,instrument_id_value,'Buy',TIMESTAMP '2024-03-02 20:00:00 +00:00',10,100,1,t2,0);
  pkg_portfolios.post_trade(token_value,p2,instrument_id_value,'Buy',TIMESTAMP '2024-03-03 16:00:00 +00:00',10,100,1,t3,0);
  t1_hex:=RAWTOHEX(t1); t2_hex:=RAWTOHEX(t2); t3_hex:=RAWTOHEX(t3);

  pkg_duplicates.list_groups(token_value,p2,groups_json);
  groups_arr:=JSON_OBJECT_T.parse(groups_json).get_array('groups');
  assert_true(groups_arr.get_size=2,'overlapping_groups_detected');

  decisions_payload:='{"decisions":['
    ||'{"action":"keep_one","member_ids":["'||t1_hex||'","'||t2_hex||'"],"keep_transaction_id":"'||t1_hex||'"},'
    ||'{"action":"keep_one","member_ids":["'||t2_hex||'","'||t3_hex||'"],"keep_transaction_id":"'||t2_hex||'"}]}';
  pkg_duplicates.preview_resolution(token_value,p2,decisions_payload,summary_json);
  summary_obj:=JSON_OBJECT_T.parse(summary_json);
  assert_true(NOT read_bool(summary_obj,'can_apply') AND summary_obj.get_number('error_code')=-20621,
    'overlapping_conflict_preview_rejected');
  BEGIN
    pkg_duplicates.apply_resolution(token_value,p2,decisions_payload,summary_json);
    RAISE_APPLICATION_ERROR(-20692,'conflicting_overlap_applied');
  EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-20621 THEN RAISE; END IF; END;
  SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=p2 AND type='Buy';
  assert_true(n=3,'overlapping_conflict_apply_rejected_atomically');

  decisions_payload:='{"decisions":['
    ||'{"action":"keep_one","member_ids":["'||t1_hex||'","'||t2_hex||'"],"keep_transaction_id":"'||t2_hex||'"},'
    ||'{"action":"keep_one","member_ids":["'||t2_hex||'","'||t3_hex||'"],"keep_transaction_id":"'||t2_hex||'"}]}';
  pkg_duplicates.preview_resolution(token_value,p2,decisions_payload,summary_json);
  summary_obj:=JSON_OBJECT_T.parse(summary_json);
  assert_true(read_bool(summary_obj,'can_apply') AND NOT read_bool(summary_obj,'applied')
    AND summary_obj.get_number('removed_count')=2,
    'consistent_overlap_preview_succeeds_without_writes');
  SELECT COUNT(*) INTO n FROM transactions WHERE portfolio_id=p2 AND type='Buy';
  assert_true(n=3,'preview_leaves_transactions_untouched');

  pkg_duplicates.apply_resolution(token_value,p2,decisions_payload,summary_json);
  summary_obj:=JSON_OBJECT_T.parse(summary_json);
  assert_true(read_bool(summary_obj,'applied') AND summary_obj.get_number('removed_count')=2,
    'consistent_overlap_applied');
  SELECT quantity INTO qty_val FROM assets WHERE portfolio_id=p2 AND instrument_id=instrument_id_value;
  SELECT SUM(CASE WHEN type IN ('Deposit','Sell') THEN gross_amount ELSE -gross_amount END-fee_amount)
    INTO cash_val FROM transactions WHERE portfolio_id=p2;
  assert_true(qty_val=10 AND cash_val=8999,'overlapping_groups_recalculate_position_and_cash');
  SELECT COUNT(*) INTO n FROM audit_log
    WHERE user_id=user_id_value AND action='DuplicateResolutionApplied' AND JSON_VALUE(metadata_json,'$.portfolio_id')=RAWTOHEX(p2);
  assert_true(n=1,'duplicate_resolution_writes_audit');

  pkg_duplicates.list_groups(token_value,p2,groups_json);
  groups_arr:=JSON_OBJECT_T.parse(groups_json).get_array('groups');
  assert_true(groups_arr.get_size=0,'resolved_overlapping_groups_disappear');

  -- 4. Отказ из-за последующего дефицита остатка откатывает весь пакет, включая подтверждённые пары
  pkg_portfolios.post_trade(token_value,p2,instrument_id_value,'Buy',TIMESTAMP '2024-03-10 10:00:00 +00:00',10,100,1,p_a,0);
  pkg_portfolios.post_trade(token_value,p2,instrument_id_value,'Buy',TIMESTAMP '2024-03-10 11:00:00 +00:00',10,100,1,p_b,0);
  pkg_portfolios.post_trade(token_value,p2,instrument_id_value,'Sell',TIMESTAMP '2024-03-11 10:00:00 +00:00',25,110,0,t3,0);
  pkg_portfolios.post_cash(token_value,p2,'Deposit',TIMESTAMP '2024-03-12 10:00:00 +00:00',500,'USD',0,p_c,0);
  pkg_portfolios.post_cash(token_value,p2,'Deposit',TIMESTAMP '2024-03-12 12:00:00 +00:00',500,'USD',0,p_d,0);
  pa_hex:=RAWTOHEX(p_a); pb_hex:=RAWTOHEX(p_b); pc_hex:=RAWTOHEX(p_c); pd_hex:=RAWTOHEX(p_d);

  decisions_payload:='{"decisions":['
    ||'{"action":"keep_one","member_ids":["'||pa_hex||'","'||pb_hex||'"],"keep_transaction_id":"'||pa_hex||'"},'
    ||'{"action":"keep_all_distinct","member_ids":["'||pc_hex||'","'||pd_hex||'"]}]}';
  pkg_duplicates.preview_resolution(token_value,p2,decisions_payload,summary_json);
  summary_obj:=JSON_OBJECT_T.parse(summary_json);
  assert_true(NOT read_bool(summary_obj,'can_apply') AND summary_obj.get_number('error_code')=-20108,
    'balance_deficit_preview_reports_exact_ledger_error');

  SELECT COUNT(*) INTO n FROM audit_log
    WHERE user_id=user_id_value AND action='DuplicatePairConfirmedDistinct' AND JSON_VALUE(metadata_json,'$.portfolio_id')=RAWTOHEX(p2);
  assert_true(n=0,'preview_failure_has_no_audit_side_effects');

  BEGIN
    pkg_duplicates.apply_resolution(token_value,p2,decisions_payload,summary_json);
    RAISE_APPLICATION_ERROR(-20693,'deficit_batch_applied');
  EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-20108 THEN RAISE; END IF; END;
  SELECT quantity INTO qty_val FROM assets WHERE portfolio_id=p2 AND instrument_id=instrument_id_value;
  SELECT COUNT(*) INTO n FROM audit_log
    WHERE user_id=user_id_value AND action='DuplicatePairConfirmedDistinct' AND JSON_VALUE(metadata_json,'$.portfolio_id')=RAWTOHEX(p2);
  assert_true(qty_val=5 AND n=0,'balance_deficit_rejects_batch_atomically');

  -- 5. Чужой пользователь отклонён, а грант API выдан роли
  BEGIN
    pkg_duplicates.list_groups(other_token,p2,groups_json);
    RAISE_APPLICATION_ERROR(-20694,'non_owner_list_accepted');
  EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-20620 THEN RAISE; END IF; END;
  SELECT COUNT(*) INTO n FROM role_tab_privs
    WHERE role='PROXIMA_API_ROLE' AND owner='PROXIMA_OWNER' AND table_name='PKG_DUPLICATES' AND privilege='EXECUTE';
  assert_true(n=1,'non_owner_rejected_and_api_grant_verified');

  ROLLBACK TO dup_fixture;
EXCEPTION WHEN OTHERS THEN
  ROLLBACK TO dup_fixture;
  RAISE;
END;
/

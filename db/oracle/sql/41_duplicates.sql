WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
CREATE OR REPLACE PACKAGE pkg_duplicates AUTHID DEFINER AS
  PROCEDURE list_groups(p_token VARCHAR2,p_portfolio_id RAW,p_groups_json OUT CLOB);
  PROCEDURE preview_resolution(p_token VARCHAR2,p_portfolio_id RAW,p_decisions_json CLOB,p_summary_json OUT CLOB);
  PROCEDURE apply_resolution(p_token VARCHAR2,p_portfolio_id RAW,p_decisions_json CLOB,p_summary_json OUT CLOB);
END pkg_duplicates;
/
CREATE OR REPLACE PACKAGE BODY pkg_duplicates AS
  c_confirmed_action CONSTANT VARCHAR2(40):='DuplicatePairConfirmedDistinct';
  c_applied_action CONSTANT VARCHAR2(40):='DuplicateResolutionApplied';
  c_max_bk_nodes CONSTANT PLS_INTEGER:=48;

  TYPE str_set_type IS TABLE OF BOOLEAN INDEX BY VARCHAR2(65);
  TYPE pair_rec IS RECORD(tx_a VARCHAR2(32),tx_b VARCHAR2(32));
  TYPE pair_map_type IS TABLE OF pair_rec INDEX BY VARCHAR2(65);
  TYPE tx_item_rec IS RECORD(
    tx_id VARCHAR2(32),
    kind VARCHAR2(20),
    asset_hex VARCHAR2(32),
    ticker VARCHAR2(255),
    instrument_name VARCHAR2(255),
    currency VARCHAR2(3),
    qty NUMBER,
    price NUMBER,
    gross_amount NUMBER,
    fee_amount NUMBER,
    trade_date_text VARCHAR2(64),
    trade_utc TIMESTAMP(9),
    operation_order NUMBER,
    import_batch_hex VARCHAR2(32),
    source_file VARCHAR2(255),
    broker VARCHAR2(255),
    external_id VARCHAR2(255),
    bucket_key VARCHAR2(160)
  );
  TYPE tx_table_type IS TABLE OF tx_item_rec INDEX BY PLS_INTEGER;
  TYPE idx_list_type IS TABLE OF PLS_INTEGER INDEX BY PLS_INTEGER;
  TYPE idx_set_type IS TABLE OF BOOLEAN INDEX BY PLS_INTEGER;

  PROCEDURE invalid(p_message VARCHAR2) IS
  BEGIN RAISE_APPLICATION_ERROR(-20620,p_message); END;

  FUNCTION actor(p_token VARCHAR2) RETURN RAW IS
    result RAW(16); role_value VARCHAR2(255);
  BEGIN
    pkg_auth.begin_request(p_token);
    result:=pkg_auth.current_user_id;
    SELECT role INTO role_value FROM users WHERE id=result;
    IF role_value NOT IN ('PrivateInvestor','FinancialConsultant') THEN
      invalid('Investor or consultant required');
    END IF;
    RETURN result;
  END;

  PROCEDURE owned(p_user RAW,p_portfolio RAW,p_lock BOOLEAN DEFAULT FALSE) IS
    owner_value RAW(16); archived NUMBER;
  BEGIN
    IF p_portfolio IS NULL THEN invalid('Portfolio unavailable'); END IF;
    IF p_lock THEN
      SELECT owner_user_id,is_archived INTO owner_value,archived FROM portfolios WHERE id=p_portfolio FOR UPDATE;
    ELSE
      SELECT owner_user_id,is_archived INTO owner_value,archived FROM portfolios WHERE id=p_portfolio;
    END IF;
    IF owner_value<>p_user OR archived<>0 THEN invalid('Portfolio unavailable'); END IF;
  EXCEPTION WHEN NO_DATA_FOUND THEN invalid('Portfolio unavailable');
  END;

  FUNCTION fifo_history_complete(p_portfolio RAW) RETURN NUMBER IS
    missing_count NUMBER;
  BEGIN
    SELECT COUNT(*) INTO missing_count FROM assets a
      LEFT JOIN (
        SELECT asset_id,SUM(CASE type WHEN 'Buy' THEN quantity ELSE -quantity END) AS balance
        FROM transactions WHERE portfolio_id=p_portfolio AND type IN ('Buy','Sell') GROUP BY asset_id
      ) h ON h.asset_id=a.id
      WHERE a.portfolio_id=p_portfolio AND a.quantity<>NVL(h.balance,0);
    RETURN CASE WHEN missing_count=0 THEN 1 ELSE 0 END;
  END;

  FUNCTION pair_key(p_a VARCHAR2,p_b VARCHAR2) RETURN VARCHAR2 IS
  BEGIN
    RETURN LEAST(p_a,p_b)||':'||GREATEST(p_a,p_b);
  END;

  FUNCTION load_confirmed_pairs(p_user RAW,p_portfolio RAW) RETURN str_set_type IS
    result str_set_type;
    portfolio_hex VARCHAR2(32):=RAWTOHEX(p_portfolio);
    key_value VARCHAR2(65);
  BEGIN
    FOR r IN (
      SELECT JSON_VALUE(metadata_json,'$.pair_key') AS pk
      FROM audit_log
      WHERE user_id=p_user
        AND action=c_confirmed_action
        AND JSON_VALUE(metadata_json,'$.portfolio_id')=portfolio_hex
    ) LOOP
      IF r.pk IS NOT NULL THEN
        key_value:=r.pk;
        result(key_value):=TRUE;
      END IF;
    END LOOP;
    RETURN result;
  END;

  FUNCTION transaction_snapshot(p_id RAW) RETURN CLOB IS
    result CLOB;
  BEGIN
    SELECT JSON_OBJECT(
      'id' VALUE RAWTOHEX(id),
      'type' VALUE type,
      'trade_date' VALUE TO_CHAR(trade_date,'YYYY-MM-DD"T"HH24:MI:SS.FF9TZH:TZM'),
      'asset_id' VALUE RAWTOHEX(asset_id),
      'currency' VALUE currency,
      'quantity' VALUE quantity,
      'price' VALUE price,
      'gross_amount' VALUE gross_amount,
      'fee_amount' VALUE fee_amount,
      'operation_order' VALUE operation_order,
      'import_batch_id' VALUE RAWTOHEX(import_batch_id),
      'external_id' VALUE external_id
      RETURNING CLOB)
    INTO result FROM transactions WHERE id=p_id;
    RETURN result;
  END;

  FUNCTION within_24h(p_a TIMESTAMP,p_b TIMESTAMP) RETURN BOOLEAN IS
  BEGIN
    RETURN p_b<=p_a+INTERVAL '1' DAY AND p_a<=p_b+INTERVAL '1' DAY;
  END;

  PROCEDURE list_groups(p_token VARCHAR2,p_portfolio_id RAW,p_groups_json OUT CLOB) IS
    user_value RAW(16);
    confirmed str_set_type;
    items tx_table_type;
    item_count PLS_INTEGER:=0;
    visited idx_set_type;
    groups_arr JSON_ARRAY_T:=JSON_ARRAY_T();
    root_obj JSON_OBJECT_T:=JSON_OBJECT_T();

    FUNCTION adjacent(p_i PLS_INTEGER,p_j PLS_INTEGER) RETURN BOOLEAN IS
    BEGIN
      IF p_i=p_j THEN RETURN FALSE; END IF;
      IF NOT within_24h(items(p_i).trade_utc,items(p_j).trade_utc) THEN RETURN FALSE; END IF;
      RETURN NOT confirmed.EXISTS(pair_key(items(p_i).tx_id,items(p_j).tx_id));
    END;

    PROCEDURE emit_clique(p_clique idx_list_type) IS
      sorted idx_list_type:=p_clique;
      tmp PLS_INTEGER;
      members_arr JSON_ARRAY_T:=JSON_ARRAY_T();
      member_obj JSON_OBJECT_T;
      group_obj JSON_OBJECT_T:=JSON_OBJECT_T();
      ids_csv VARCHAR2(32767):='';
      first_idx PLS_INTEGER;
      hash_hex VARCHAR2(64);
    BEGIN
      IF sorted.COUNT<2 THEN RETURN; END IF;
      FOR i IN 1..sorted.COUNT-1 LOOP
        FOR j IN i+1..sorted.COUNT LOOP
          IF items(sorted(j)).trade_utc<items(sorted(i)).trade_utc
            OR (items(sorted(j)).trade_utc=items(sorted(i)).trade_utc
              AND (items(sorted(j)).operation_order<items(sorted(i)).operation_order
                OR (items(sorted(j)).operation_order=items(sorted(i)).operation_order
                  AND items(sorted(j)).tx_id<items(sorted(i)).tx_id))) THEN
            tmp:=sorted(i); sorted(i):=sorted(j); sorted(j):=tmp;
          END IF;
        END LOOP;
      END LOOP;

      FOR i IN 1..sorted.COUNT LOOP
        IF i>1 THEN ids_csv:=ids_csv||','; END IF;
        ids_csv:=ids_csv||items(sorted(i)).tx_id;
        member_obj:=JSON_OBJECT_T();
        member_obj.put('transaction_id',items(sorted(i)).tx_id);
        member_obj.put('trade_date',items(sorted(i)).trade_date_text);
        member_obj.put('operation_order',items(sorted(i)).operation_order);
        member_obj.put('fee_amount',items(sorted(i)).fee_amount);
        IF items(sorted(i)).import_batch_hex IS NOT NULL THEN
          member_obj.put('import_batch_id',items(sorted(i)).import_batch_hex);
        ELSE
          member_obj.put_null('import_batch_id');
        END IF;
        IF items(sorted(i)).source_file IS NOT NULL THEN
          member_obj.put('source_file',items(sorted(i)).source_file);
        ELSE
          member_obj.put_null('source_file');
        END IF;
        IF items(sorted(i)).broker IS NOT NULL THEN
          member_obj.put('broker',items(sorted(i)).broker);
        ELSE
          member_obj.put_null('broker');
        END IF;
        IF items(sorted(i)).external_id IS NOT NULL THEN
          member_obj.put('external_id',items(sorted(i)).external_id);
        ELSE
          member_obj.put_null('external_id');
        END IF;
        members_arr.append(member_obj);
      END LOOP;

      first_idx:=sorted(1);
      hash_hex:=RAWTOHEX(DBMS_CRYPTO.HASH(UTL_RAW.CAST_TO_RAW(ids_csv),DBMS_CRYPTO.HASH_SH256));
      group_obj.put('group_key','GRP:'||hash_hex);
      group_obj.put('type',items(first_idx).kind);
      IF items(first_idx).ticker IS NOT NULL THEN
        group_obj.put('ticker',items(first_idx).ticker);
      ELSE
        group_obj.put_null('ticker');
      END IF;
      IF items(first_idx).instrument_name IS NOT NULL THEN
        group_obj.put('instrument_name',items(first_idx).instrument_name);
      ELSE
        group_obj.put_null('instrument_name');
      END IF;
      group_obj.put('currency',items(first_idx).currency);
      group_obj.put('quantity',items(first_idx).qty);
      group_obj.put('price',items(first_idx).price);
      group_obj.put('gross_amount',items(first_idx).gross_amount);
      group_obj.put('members',members_arr);
      groups_arr.append(group_obj);
    END;

    PROCEDURE bron_kerbosch(p_r idx_list_type,p_p idx_list_type,p_x idx_list_type) IS
      next_r idx_list_type;
      next_p idx_list_type;
      next_x idx_list_type;
      cur_p idx_list_type:=p_p;
      cur_x idx_list_type:=p_x;
      removed_p idx_set_type;
      active_p_count PLS_INTEGER:=cur_p.COUNT;
      v PLS_INTEGER;
      w PLS_INTEGER;
      pivot PLS_INTEGER:=NULL;
      best_deg PLS_INTEGER:=-1;
      deg PLS_INTEGER;
      skip_v BOOLEAN;
    BEGIN
      IF active_p_count=0 AND cur_x.COUNT=0 THEN
        IF p_r.COUNT>=2 THEN emit_clique(p_r); END IF;
        RETURN;
      END IF;
      IF active_p_count=0 THEN RETURN; END IF;

      -- выбор вершины с наибольшим числом соседей уменьшает ветвление
      FOR i IN 1..cur_p.COUNT LOOP
        IF NOT removed_p.EXISTS(cur_p(i)) THEN
          deg:=0;
          FOR j IN 1..cur_p.COUNT LOOP
            IF NOT removed_p.EXISTS(cur_p(j)) AND adjacent(cur_p(i),cur_p(j)) THEN deg:=deg+1; END IF;
          END LOOP;
          IF deg>best_deg THEN best_deg:=deg; pivot:=cur_p(i); END IF;
        END IF;
      END LOOP;
      FOR i IN 1..cur_x.COUNT LOOP
        deg:=0;
        FOR j IN 1..cur_p.COUNT LOOP
          IF NOT removed_p.EXISTS(cur_p(j)) AND adjacent(cur_x(i),cur_p(j)) THEN deg:=deg+1; END IF;
        END LOOP;
        IF deg>best_deg THEN best_deg:=deg; pivot:=cur_x(i); END IF;
      END LOOP;

      FOR i IN 1..cur_p.COUNT LOOP
        v:=cur_p(i);
        IF NOT removed_p.EXISTS(v) THEN
          skip_v:=pivot IS NOT NULL AND adjacent(pivot,v);
          IF NOT skip_v THEN
            next_r:=p_r;
            next_r(next_r.COUNT+1):=v;
            next_p.DELETE;
            FOR j IN 1..cur_p.COUNT LOOP
              w:=cur_p(j);
              IF NOT removed_p.EXISTS(w) AND adjacent(v,w) THEN next_p(next_p.COUNT+1):=w; END IF;
            END LOOP;
            next_x.DELETE;
            FOR j IN 1..cur_x.COUNT LOOP
              w:=cur_x(j);
              IF adjacent(v,w) THEN next_x(next_x.COUNT+1):=w; END IF;
            END LOOP;
            bron_kerbosch(next_r,next_p,next_x);
            removed_p(v):=TRUE;
            cur_x(cur_x.COUNT+1):=v;
          END IF;
        END IF;
      END LOOP;
    END;

    PROCEDURE emit_sliding_window(p_comp idx_list_type) IS
      sorted idx_list_type:=p_comp;
      tmp PLS_INTEGER;
      win idx_list_type;
      prev_end PLS_INTEGER:=0;
      end_idx PLS_INTEGER;
    BEGIN
      FOR i IN 1..sorted.COUNT-1 LOOP
        FOR j IN i+1..sorted.COUNT LOOP
          IF items(sorted(j)).trade_utc<items(sorted(i)).trade_utc
            OR (items(sorted(j)).trade_utc=items(sorted(i)).trade_utc
              AND (items(sorted(j)).operation_order<items(sorted(i)).operation_order
                OR (items(sorted(j)).operation_order=items(sorted(i)).operation_order
                  AND items(sorted(j)).tx_id<items(sorted(i)).tx_id))) THEN
            tmp:=sorted(i); sorted(i):=sorted(j); sorted(j):=tmp;
          END IF;
        END LOOP;
      END LOOP;
      FOR i IN 1..sorted.COUNT LOOP
        end_idx:=i;
        WHILE end_idx<sorted.COUNT AND adjacent(sorted(i),sorted(end_idx+1)) LOOP
          end_idx:=end_idx+1;
        END LOOP;
        IF end_idx>i AND end_idx>prev_end THEN
          win.DELETE;
          FOR k IN i..end_idx LOOP
            win(win.COUNT+1):=sorted(k);
          END LOOP;
          emit_clique(win);
          prev_end:=end_idx;
        END IF;
      END LOOP;
    END;

    PROCEDURE process_bucket(p_start PLS_INTEGER,p_end PLS_INTEGER) IS
      comp idx_list_type;
      queue idx_list_type;
      q_head PLS_INTEGER;
      u PLS_INTEGER;
      empty_r idx_list_type;
      empty_x idx_list_type;
    BEGIN
      IF p_end-p_start+1<2 THEN RETURN; END IF;
      FOR i IN p_start..p_end LOOP
        IF NOT visited.EXISTS(i) THEN
          comp.DELETE; queue.DELETE; q_head:=1;
          visited(i):=TRUE; queue(1):=i;
          WHILE q_head<=queue.COUNT LOOP
            u:=queue(q_head); q_head:=q_head+1;
            comp(comp.COUNT+1):=u;
            FOR v IN p_start..p_end LOOP
              IF NOT visited.EXISTS(v) AND adjacent(u,v) THEN
                visited(v):=TRUE;
                queue(queue.COUNT+1):=v;
              END IF;
            END LOOP;
          END LOOP;
          IF comp.COUNT>=2 THEN
            IF comp.COUNT<=c_max_bk_nodes THEN
              bron_kerbosch(empty_r,comp,empty_x);
            ELSE
              emit_sliding_window(comp);
            END IF;
          END IF;
        END IF;
      END LOOP;
    END;
  BEGIN
    user_value:=actor(p_token);
    owned(user_value,p_portfolio_id,FALSE);
    confirmed:=load_confirmed_pairs(user_value,p_portfolio_id);

    FOR r IN (
      SELECT RAWTOHEX(t.id) AS tx_id,t.type,RAWTOHEX(t.asset_id) AS asset_hex,
        i.ticker,i.name AS instrument_name,t.currency,t.quantity,t.price,t.gross_amount,t.fee_amount,
        TO_CHAR(t.trade_date,'YYYY-MM-DD"T"HH24:MI:SS.FF9TZH:TZM') AS trade_date_text,
        SYS_EXTRACT_UTC(t.trade_date) AS trade_utc,
        t.operation_order,RAWTOHEX(t.import_batch_id) AS import_batch_hex,
        b.file_name AS source_file,t.broker,t.external_id,
        t.type||'|'||NVL(RAWTOHEX(t.asset_id),'-')||'|'||t.currency||'|'||
          TO_CHAR(t.quantity,'TM9','NLS_NUMERIC_CHARACTERS=''.,''')||'|'||
          TO_CHAR(t.price,'TM9','NLS_NUMERIC_CHARACTERS=''.,''')||'|'||
          TO_CHAR(t.gross_amount,'TM9','NLS_NUMERIC_CHARACTERS=''.,''') AS bucket_key
      FROM transactions t
      LEFT JOIN assets a ON a.id=t.asset_id
      LEFT JOIN instruments i ON i.id=a.instrument_id
      LEFT JOIN import_batches b ON b.id=t.import_batch_id
      WHERE t.portfolio_id=p_portfolio_id
        AND t.type IN ('Buy','Sell','Deposit','Withdrawal')
      ORDER BY bucket_key,SYS_EXTRACT_UTC(t.trade_date),t.operation_order,t.id
    ) LOOP
      item_count:=item_count+1;
      items(item_count).tx_id:=r.tx_id;
      items(item_count).kind:=r.type;
      items(item_count).asset_hex:=r.asset_hex;
      items(item_count).ticker:=r.ticker;
      items(item_count).instrument_name:=r.instrument_name;
      items(item_count).currency:=r.currency;
      items(item_count).qty:=r.quantity;
      items(item_count).price:=r.price;
      items(item_count).gross_amount:=r.gross_amount;
      items(item_count).fee_amount:=r.fee_amount;
      items(item_count).trade_date_text:=r.trade_date_text;
      items(item_count).trade_utc:=r.trade_utc;
      items(item_count).operation_order:=r.operation_order;
      items(item_count).import_batch_hex:=r.import_batch_hex;
      items(item_count).source_file:=r.source_file;
      items(item_count).broker:=r.broker;
      items(item_count).external_id:=r.external_id;
      items(item_count).bucket_key:=r.bucket_key;
    END LOOP;

    IF item_count>=2 THEN
      DECLARE
        bucket_start PLS_INTEGER:=1;
      BEGIN
        FOR i IN 2..item_count LOOP
          IF items(i).bucket_key<>items(bucket_start).bucket_key THEN
            process_bucket(bucket_start,i-1);
            bucket_start:=i;
          END IF;
        END LOOP;
        process_bucket(bucket_start,item_count);
      END;
    END IF;

    root_obj.put('groups',groups_arr);
    p_groups_json:=root_obj.to_clob;
  END;

  FUNCTION json_string(p_obj JSON_OBJECT_T,p_key VARCHAR2) RETURN VARCHAR2 IS
    elem JSON_ELEMENT_T;
  BEGIN
    IF NOT p_obj.has(p_key) THEN RETURN NULL; END IF;
    elem:=p_obj.get(p_key);
    IF elem IS NULL OR elem.is_null OR NOT elem.is_string THEN RETURN NULL; END IF;
    RETURN p_obj.get_string(p_key);
  END;

  FUNCTION build_summary_json(
    p_can_apply BOOLEAN,
    p_applied BOOLEAN,
    p_removed_count PLS_INTEGER,
    p_confirmed_count PLS_INTEGER,
    p_removed_ids JSON_ARRAY_T,
    p_error_code NUMBER,
    p_error_message VARCHAR2
  ) RETURN CLOB IS
    obj JSON_OBJECT_T:=JSON_OBJECT_T();
  BEGIN
    obj.put('can_apply',p_can_apply);
    obj.put('applied',p_applied);
    obj.put('removed_count',p_removed_count);
    obj.put('confirmed_distinct_count',p_confirmed_count);
    obj.put('removed_transaction_ids',p_removed_ids);
    IF p_error_code IS NOT NULL THEN
      obj.put('error_code',p_error_code);
    ELSE
      obj.put_null('error_code');
    END IF;
    IF p_error_message IS NOT NULL THEN
      obj.put('error_message',p_error_message);
    ELSE
      obj.put_null('error_message');
    END IF;
    RETURN obj.to_clob;
  END;

  PROCEDURE resolve_internal(
    p_token VARCHAR2,
    p_portfolio_id RAW,
    p_decisions_json CLOB,
    p_commit_changes BOOLEAN,
    p_summary_json OUT CLOB
  ) IS
    user_value RAW(16);
    root_obj JSON_OBJECT_T;
    decisions_elem JSON_ELEMENT_T;
    decisions_arr JSON_ARRAY_T;
    decision_elem JSON_ELEMENT_T;
    decision_obj JSON_OBJECT_T;
    members_elem JSON_ELEMENT_T;
    members_arr JSON_ARRAY_T;
    action_value VARCHAR2(40);
    keep_id VARCHAR2(32);

    TYPE member_info_rec IS RECORD(
      tx_id VARCHAR2(32),
      kind VARCHAR2(20),
      asset_hex VARCHAR2(32),
      currency VARCHAR2(3),
      qty NUMBER,
      price NUMBER,
      gross_amount NUMBER,
      trade_utc TIMESTAMP(9)
    );
    TYPE member_list_type IS TABLE OF member_info_rec INDEX BY PLS_INTEGER;
    members member_list_type;
    local_seen str_set_type;

    confirmed_pairs str_set_type;
    keep_set str_set_type;
    remove_set str_set_type;
    distinct_pairs pair_map_type;

    member_hex VARCHAR2(32);
    found_keep BOOLEAN;
    tx_key VARCHAR2(65);
    pk VARCHAR2(65);
    removed_ids_arr JSON_ARRAY_T:=JSON_ARRAY_T();
    removed_snapshots JSON_ARRAY_T:=JSON_ARRAY_T();
    confirmed_keys_arr JSON_ARRAY_T:=JSON_ARRAY_T();
    removed_count PLS_INTEGER:=0;
    confirmed_count PLS_INTEGER:=0;
    sim_error_code NUMBER:=NULL;
    sim_error_message VARCHAR2(2000):=NULL;
    audit_meta CLOB;
    audit_obj JSON_OBJECT_T;
  BEGIN
    SAVEPOINT dup_api;
    user_value:=actor(p_token);
    owned(user_value,p_portfolio_id,TRUE);
    IF fifo_history_complete(p_portfolio_id)=0 THEN
      RAISE_APPLICATION_ERROR(-20408,'Starting positions require purchase history before replay');
    END IF;

    IF p_decisions_json IS NULL OR DBMS_LOB.GETLENGTH(p_decisions_json)=0 THEN
      invalid('Decisions payload required');
    END IF;
    BEGIN
      root_obj:=JSON_OBJECT_T.parse(p_decisions_json);
    EXCEPTION WHEN OTHERS THEN
      invalid('Malformed decisions JSON');
    END;
    IF NOT root_obj.has('decisions') THEN invalid('Decisions array required'); END IF;
    decisions_elem:=root_obj.get('decisions');
    IF decisions_elem IS NULL OR NOT decisions_elem.is_array THEN invalid('Decisions array required'); END IF;
    decisions_arr:=TREAT(decisions_elem AS JSON_ARRAY_T);
    IF decisions_arr.get_size=0 THEN invalid('At least one group decision required'); END IF;

    confirmed_pairs:=load_confirmed_pairs(user_value,p_portfolio_id);

    FOR i IN 0..decisions_arr.get_size-1 LOOP
      decision_elem:=decisions_arr.get(i);
      IF decision_elem IS NULL OR NOT decision_elem.is_object THEN invalid('Invalid decision entry'); END IF;
      decision_obj:=TREAT(decision_elem AS JSON_OBJECT_T);
      action_value:=json_string(decision_obj,'action');
      IF action_value IS NULL OR action_value NOT IN ('keep_one','keep_all_distinct') THEN
        invalid('Unsupported duplicate resolution action');
      END IF;
      IF NOT decision_obj.has('member_ids') THEN invalid('Group member_ids required'); END IF;
      members_elem:=decision_obj.get('member_ids');
      IF members_elem IS NULL OR NOT members_elem.is_array THEN invalid('Group member_ids must be an array'); END IF;
      members_arr:=TREAT(members_elem AS JSON_ARRAY_T);
      IF members_arr.get_size<2 THEN invalid('Duplicate group must contain at least two transactions'); END IF;

      members.DELETE;
      local_seen.DELETE;
      FOR m IN 0..members_arr.get_size-1 LOOP
        IF members_arr.get(m) IS NULL OR NOT members_arr.get(m).is_string THEN
          invalid('Invalid transaction identifier in member_ids');
        END IF;
        member_hex:=UPPER(TRIM(members_arr.get_string(m)));
        IF member_hex IS NULL OR NOT REGEXP_LIKE(member_hex,'^[0-9A-F]{32}$','c') THEN
          invalid('Invalid transaction identifier format');
        END IF;
        IF local_seen.EXISTS(member_hex) THEN
          invalid('Duplicate transaction identifier inside group');
        END IF;
        local_seen(member_hex):=TRUE;

        BEGIN
          SELECT RAWTOHEX(id),type,RAWTOHEX(asset_id),currency,quantity,price,gross_amount,SYS_EXTRACT_UTC(trade_date)
            INTO members(m+1).tx_id,members(m+1).kind,members(m+1).asset_hex,members(m+1).currency,
                 members(m+1).qty,members(m+1).price,members(m+1).gross_amount,members(m+1).trade_utc
            FROM transactions
            WHERE portfolio_id=p_portfolio_id AND id=HEXTORAW(member_hex);
        EXCEPTION WHEN NO_DATA_FOUND THEN
          RAISE_APPLICATION_ERROR(-20622,'Operation no longer exists in portfolio: '||member_hex);
        END;
        IF members(m+1).kind NOT IN ('Buy','Sell','Deposit','Withdrawal') THEN
          RAISE_APPLICATION_ERROR(-20622,'Operation type cannot be merged as duplicate: '||members(m+1).kind);
        END IF;
      END LOOP;

      FOR m IN 2..members.COUNT LOOP
        IF members(m).kind<>members(1).kind
          OR NVL(members(m).asset_hex,'-')<>NVL(members(1).asset_hex,'-')
          OR members(m).currency<>members(1).currency
          OR members(m).qty<>members(1).qty
          OR members(m).price<>members(1).price
          OR members(m).gross_amount<>members(1).gross_amount THEN
          invalid('Group members do not share identical instrument, currency, quantity and price');
        END IF;
      END LOOP;
      FOR a IN 1..members.COUNT-1 LOOP
        FOR b IN a+1..members.COUNT LOOP
          IF NOT within_24h(members(a).trade_utc,members(b).trade_utc) THEN
            invalid('Group members exceed 24-hour similarity window');
          END IF;
        END LOOP;
      END LOOP;

      IF action_value='keep_one' THEN
        keep_id:=UPPER(TRIM(json_string(decision_obj,'keep_transaction_id')));
        IF keep_id IS NULL THEN invalid('keep_transaction_id required for keep_one'); END IF;
        found_keep:=FALSE;
        FOR m IN 1..members.COUNT LOOP
          IF members(m).tx_id=keep_id THEN
            found_keep:=TRUE;
            keep_set(keep_id):=TRUE;
          ELSE
            remove_set(members(m).tx_id):=TRUE;
          END IF;
        END LOOP;
        IF NOT found_keep THEN invalid('keep_transaction_id must belong to member_ids'); END IF;
      ELSE
        FOR m IN 1..members.COUNT LOOP
          keep_set(members(m).tx_id):=TRUE;
        END LOOP;
        FOR a IN 1..members.COUNT-1 LOOP
          FOR b IN a+1..members.COUNT LOOP
            pk:=pair_key(members(a).tx_id,members(b).tx_id);
            IF NOT confirmed_pairs.EXISTS(pk) AND NOT distinct_pairs.EXISTS(pk) THEN
              distinct_pairs(pk).tx_a:=LEAST(members(a).tx_id,members(b).tx_id);
              distinct_pairs(pk).tx_b:=GREATEST(members(a).tx_id,members(b).tx_id);
            END IF;
          END LOOP;
        END LOOP;
      END IF;
    END LOOP;

    tx_key:=remove_set.FIRST;
    WHILE tx_key IS NOT NULL LOOP
      removed_count:=removed_count+1;
      removed_ids_arr.append(tx_key);
      IF keep_set.EXISTS(tx_key) THEN
        IF p_commit_changes THEN
          RAISE_APPLICATION_ERROR(-20621,'Conflicting decisions across overlapping groups for transaction '||tx_key);
        ELSE
          ROLLBACK TO dup_api;
          p_summary_json:=build_summary_json(FALSE,FALSE,removed_count,distinct_pairs.COUNT,removed_ids_arr,
            -20621,'Conflicting decisions across overlapping groups for transaction '||tx_key);
          RETURN;
        END IF;
      END IF;
      tx_key:=remove_set.NEXT(tx_key);
    END LOOP;

    confirmed_count:=distinct_pairs.COUNT;

    IF removed_count>0 THEN
      tx_key:=remove_set.FIRST;
      WHILE tx_key IS NOT NULL LOOP
        removed_snapshots.append(JSON_OBJECT_T.parse(transaction_snapshot(HEXTORAW(tx_key))));
        tx_key:=remove_set.NEXT(tx_key);
      END LOOP;

      SAVEPOINT dup_simulation;
      BEGIN
        tx_key:=remove_set.FIRST;
        WHILE tx_key IS NOT NULL LOOP
          DELETE FROM transactions WHERE portfolio_id=p_portfolio_id AND id=HEXTORAW(tx_key);
          IF SQL%ROWCOUNT<>1 THEN
            RAISE_APPLICATION_ERROR(-20622,'Operation no longer exists in portfolio: '||tx_key);
          END IF;
          tx_key:=remove_set.NEXT(tx_key);
        END LOOP;
        pkg_ledger.recalculate(user_value,p_portfolio_id);
      EXCEPTION WHEN OTHERS THEN
        IF NOT p_commit_changes AND SQLCODE IN (-20108,-20109,-20408,-20103,-20104) THEN
          sim_error_code:=SQLCODE;
          sim_error_message:=SUBSTR(SQLERRM,1,1800);
          ROLLBACK TO dup_simulation;
        ELSE
          RAISE;
        END IF;
      END;

      IF sim_error_code IS NOT NULL THEN
        ROLLBACK TO dup_api;
        p_summary_json:=build_summary_json(FALSE,FALSE,removed_count,confirmed_count,removed_ids_arr,sim_error_code,sim_error_message);
        RETURN;
      END IF;
    END IF;

    IF NOT p_commit_changes THEN
      ROLLBACK TO dup_api;
      p_summary_json:=build_summary_json(TRUE,FALSE,removed_count,confirmed_count,removed_ids_arr,NULL,NULL);
      RETURN;
    END IF;

    pk:=distinct_pairs.FIRST;
    WHILE pk IS NOT NULL LOOP
      confirmed_keys_arr.append(pk);
      audit_obj:=JSON_OBJECT_T();
      audit_obj.put('portfolio_id',RAWTOHEX(p_portfolio_id));
      audit_obj.put('pair_key',pk);
      audit_obj.put('tx_a',distinct_pairs(pk).tx_a);
      audit_obj.put('tx_b',distinct_pairs(pk).tx_b);
      audit_meta:=audit_obj.to_clob;
      INSERT INTO audit_log(user_id,action,timestamp,metadata_json)
        VALUES(user_value,c_confirmed_action,SYSTIMESTAMP,audit_meta);
      pk:=distinct_pairs.NEXT(pk);
    END LOOP;

    audit_obj:=JSON_OBJECT_T();
    audit_obj.put('portfolio_id',RAWTOHEX(p_portfolio_id));
    audit_obj.put('removed_count',removed_count);
    audit_obj.put('confirmed_distinct_count',confirmed_count);
    audit_obj.put('removed_transactions',removed_snapshots);
    audit_obj.put('confirmed_pairs',confirmed_keys_arr);
    audit_meta:=audit_obj.to_clob;
    INSERT INTO audit_log(user_id,action,timestamp,metadata_json)
      VALUES(user_value,c_applied_action,SYSTIMESTAMP,audit_meta);

    p_summary_json:=build_summary_json(TRUE,TRUE,removed_count,confirmed_count,removed_ids_arr,NULL,NULL);
  EXCEPTION WHEN OTHERS THEN
    ROLLBACK TO dup_api;
    p_summary_json:=NULL;
    RAISE;
  END;

  PROCEDURE preview_resolution(p_token VARCHAR2,p_portfolio_id RAW,p_decisions_json CLOB,p_summary_json OUT CLOB) IS
  BEGIN
    resolve_internal(p_token,p_portfolio_id,p_decisions_json,FALSE,p_summary_json);
  END;

  PROCEDURE apply_resolution(p_token VARCHAR2,p_portfolio_id RAW,p_decisions_json CLOB,p_summary_json OUT CLOB) IS
  BEGIN
    resolve_internal(p_token,p_portfolio_id,p_decisions_json,TRUE,p_summary_json);
  END;
END pkg_duplicates;
/

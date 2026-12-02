WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
CREATE OR REPLACE PACKAGE pkg_tax AUTHID DEFINER AS
  PROCEDURE calculate_portfolio_tax(
    p_token VARCHAR2,
    p_portfolio_id RAW,
    p_tax_year NUMBER,
    p_profile VARCHAR2 DEFAULT 'INDIVIDUAL',
    p_crypto_regime VARCHAR2 DEFAULT 'FOREIGN_13',
    p_result OUT CLOB
  );
END pkg_tax;
/
CREATE OR REPLACE PACKAGE BODY pkg_tax AS
  PROCEDURE fx_to_byn(
    p_currency VARCHAR2,
    p_day DATE,
    p_rate OUT NUMBER,
    p_rate_date OUT DATE,
    p_source OUT VARCHAR2
  ) IS
  BEGIN
    IF p_currency='BYN' THEN
      p_rate:=1;
      p_rate_date:=TRUNC(p_day);
      p_source:='BYN';
      RETURN;
    END IF;
    SELECT conv_rate,rate_date,source INTO p_rate,p_rate_date,p_source FROM (
      SELECT rate AS conv_rate,rate_date,source,
        CASE WHEN UPPER(source)='NBRB' THEN 0 ELSE 1 END AS src_prio,
        0 AS dir_prio,id
      FROM exchange_rates
      WHERE from_currency=p_currency AND to_currency='BYN' AND rate_date<=TRUNC(p_day) AND rate>0
      UNION ALL
      SELECT 1/rate,rate_date,source,
        CASE WHEN UPPER(source)='NBRB' THEN 0 ELSE 1 END,
        1,id
      FROM exchange_rates
      WHERE from_currency='BYN' AND to_currency=p_currency AND rate_date<=TRUNC(p_day) AND rate>0
    ) ORDER BY src_prio,rate_date DESC,dir_prio,id FETCH FIRST 1 ROW ONLY;
  EXCEPTION WHEN NO_DATA_FOUND THEN
    p_rate:=NULL;
    p_rate_date:=NULL;
    p_source:=NULL;
  END;

  FUNCTION compute_tiered_tax(
    p_profile VARCHAR2,
    p_base NUMBER
  ) RETURN NUMBER IS
  BEGIN
    IF p_base IS NULL OR p_base<=0 THEN RETURN 0; END IF;
    IF p_profile='INDIVIDUAL' THEN
      -- шкала подоходного налога физлица рб: 13% до 350 000, 25% до 600 000, 30% свыше
      IF p_base<=350000 THEN
        RETURN p_base*0.13;
      ELSIF p_base<=600000 THEN
        RETURN 350000*0.13+(p_base-350000)*0.25;
      ELSE
        RETURN 350000*0.13+250000*0.25+(p_base-600000)*0.30;
      END IF;
    ELSIF p_profile='INDIVIDUAL_ENTREPRENEUR' THEN
      IF p_base<=500000 THEN
        RETURN p_base*0.20;
      ELSE
        RETURN 500000*0.20+(p_base-500000)*0.30;
      END IF;
    ELSE
      RETURN p_base*0.20;
    END IF;
  END;

  PROCEDURE calculate_portfolio_tax(
    p_token VARCHAR2,
    p_portfolio_id RAW,
    p_tax_year NUMBER,
    p_profile VARCHAR2 DEFAULT 'INDIVIDUAL',
    p_crypto_regime VARCHAR2 DEFAULT 'FOREIGN_13',
    p_result OUT CLOB
  ) IS
    TYPE lot_rec IS RECORD(
      asset_hex VARCHAR2(32),
      remaining_qty NUMBER,
      unit_cost_byn NUMBER,
      cost_complete BOOLEAN,
      buy_tx_id VARCHAR2(32),
      buy_date VARCHAR2(32),
      buy_currency VARCHAR2(3)
    );
    TYPE lot_list_type IS TABLE OF lot_rec INDEX BY PLS_INTEGER;
    lots lot_list_type;
    lot_count PLS_INTEGER:=0;

    user_value RAW(16);
    role_value users.role%TYPE;
    current_year NUMBER:=EXTRACT(YEAR FROM SYS_EXTRACT_UTC(SYSTIMESTAMP));
    profile_norm VARCHAR2(40):=UPPER(NVL(TRIM(p_profile),'INDIVIDUAL'));
    regime_norm VARCHAR2(40):=UPPER(NVL(TRIM(p_crypto_regime),'FOREIGN_13'));
    port_dummy RAW(16);
    year_end_ts TIMESTAMP WITH TIME ZONE;

    issues_arr JSON_ARRAY_T:=JSON_ARRAY_T();
    events_arr JSON_ARRAY_T:=JSON_ARRAY_T();
    root_obj JSON_OBJECT_T:=JSON_OBJECT_T();
    sec_obj JSON_OBJECT_T:=JSON_OBJECT_T();
    cry_obj JSON_OBJECT_T:=JSON_OBJECT_T();
    rule_obj JSON_OBJECT_T:=JSON_OBJECT_T();

    total_sell_events PLS_INTEGER:=0;
    complete_sell_events PLS_INTEGER:=0;
    excluded_sell_events PLS_INTEGER:=0;

    sec_proceeds NUMBER:=0;
    sec_cost NUMBER:=0;
    sec_gains NUMBER:=0;
    sec_losses NUMBER:=0;
    sec_base NUMBER:=0;
    sec_tax NUMBER:=0;

    cry_proceeds NUMBER:=0;
    cry_cost NUMBER:=0;
    cry_gains NUMBER:=0;
    cry_losses NUMBER:=0;
    cry_base NUMBER:=0;
    cry_tax NUMBER:=0;

    total_base NUMBER:=0;
    total_tax NUMBER:=0;
    status_value VARCHAR2(32);

    PROCEDURE put_num(p_obj IN OUT JSON_OBJECT_T,p_key VARCHAR2,p_val NUMBER) IS
    BEGIN
      IF p_val IS NOT NULL THEN p_obj.put(p_key,p_val); ELSE p_obj.put_null(p_key); END IF;
    END;

    PROCEDURE put_str(p_obj IN OUT JSON_OBJECT_T,p_key VARCHAR2,p_val VARCHAR2) IS
    BEGIN
      IF p_val IS NOT NULL THEN p_obj.put(p_key,p_val); ELSE p_obj.put_null(p_key); END IF;
    END;

    PROCEDURE add_issue(
      p_kind VARCHAR2,
      p_target VARCHAR2,
      p_tx_id VARCHAR2,
      p_related_tx_id VARCHAR2,
      p_trade_date VARCHAR2,
      p_ticker VARCHAR2,
      p_currency VARCHAR2,
      p_message VARCHAR2
    ) IS
      obj JSON_OBJECT_T:=JSON_OBJECT_T();
    BEGIN
      obj.put('kind',p_kind);
      obj.put('action_target',p_target);
      put_str(obj,'transaction_id',p_tx_id);
      put_str(obj,'related_transaction_id',p_related_tx_id);
      put_str(obj,'trade_date',p_trade_date);
      put_str(obj,'ticker',p_ticker);
      put_str(obj,'currency',p_currency);
      obj.put('message',p_message);
      issues_arr.append(obj);
    END;
  BEGIN
    user_value:=pkg_auth.require_user(p_token);
    SELECT role INTO role_value FROM users WHERE id=user_value;
    IF role_value NOT IN ('PrivateInvestor','FinancialConsultant') THEN
      RAISE_APPLICATION_ERROR(-20740,'Investor or consultant required');
    END IF;

    IF p_tax_year IS NULL OR p_tax_year<>TRUNC(p_tax_year) OR p_tax_year<2000 OR p_tax_year>current_year THEN
      RAISE_APPLICATION_ERROR(-20741,'Invalid tax year');
    END IF;
    IF profile_norm NOT IN ('INDIVIDUAL','INDIVIDUAL_ENTREPRENEUR','LEGAL_ENTITY') THEN
      RAISE_APPLICATION_ERROR(-20741,'Unsupported taxpayer profile');
    END IF;
    IF regime_norm NOT IN ('FOREIGN_13','HTP_EXEMPT') THEN
      RAISE_APPLICATION_ERROR(-20741,'Unsupported crypto tax regime');
    END IF;

    BEGIN
      SELECT id INTO port_dummy FROM portfolios
        WHERE id=p_portfolio_id AND owner_user_id=user_value AND is_archived=0;
    EXCEPTION WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20742,'Portfolio unavailable');
    END;

    -- 1. проверяем, нет ли позиций с обрезанным началом истории покупок
    FOR r IN (
      SELECT i.ticker,i.currency
      FROM assets a
      JOIN instruments i ON i.id=a.instrument_id
      LEFT JOIN (
        SELECT asset_id,SUM(CASE type WHEN 'Buy' THEN quantity WHEN 'Sell' THEN -quantity ELSE 0 END) AS bal
        FROM transactions WHERE portfolio_id=p_portfolio_id AND type IN ('Buy','Sell') GROUP BY asset_id
      ) h ON h.asset_id=a.id
      WHERE a.portfolio_id=p_portfolio_id AND a.quantity>0 AND a.quantity<>NVL(h.bal,0)
    ) LOOP
      add_issue('incomplete_opening_history','trades',NULL,NULL,NULL,r.ticker,r.currency,
        'Позиция '||r.ticker||' содержит начальный остаток без полной истории покупок FIFO.');
    END LOOP;

    year_end_ts:=FROM_TZ(CAST(TO_DATE(TO_CHAR(p_tax_year+1)||'-01-01','YYYY-MM-DD') AS TIMESTAMP),'UTC');

    -- 2. прогоняем fifo по всем сделкам до конца налогового года в хронологии
    FOR r IN (
      SELECT RAWTOHEX(t.id) AS tx_hex,RAWTOHEX(t.asset_id) AS asset_hex,
        t.type,t.trade_date,TRUNC(CAST(SYS_EXTRACT_UTC(t.trade_date) AS DATE)) AS tx_day,
        EXTRACT(YEAR FROM SYS_EXTRACT_UTC(t.trade_date)) AS tx_year,
        t.quantity,t.gross_amount,t.fee_amount,t.currency,
        i.ticker,i.type AS inst_type
      FROM transactions t
      JOIN assets a ON a.id=t.asset_id
      JOIN instruments i ON i.id=a.instrument_id
      WHERE t.portfolio_id=p_portfolio_id
        AND t.type IN ('Buy','Sell')
        AND SYS_EXTRACT_UTC(t.trade_date)<SYS_EXTRACT_UTC(year_end_ts)
      ORDER BY t.trade_date,t.operation_order,t.id
    ) LOOP
      IF r.type='Buy' THEN
        DECLARE
          buy_rate NUMBER;
          buy_rate_day DATE;
          buy_rate_src VARCHAR2(255);
        BEGIN
          fx_to_byn(r.currency,r.tx_day,buy_rate,buy_rate_day,buy_rate_src);
          lot_count:=lot_count+1;
          lots(lot_count).asset_hex:=r.asset_hex;
          lots(lot_count).remaining_qty:=r.quantity;
          lots(lot_count).buy_tx_id:=r.tx_hex;
          lots(lot_count).buy_date:=TO_CHAR(r.tx_day,'YYYY-MM-DD');
          lots(lot_count).buy_currency:=r.currency;
          IF buy_rate IS NOT NULL THEN
            lots(lot_count).unit_cost_byn:=(r.gross_amount+r.fee_amount)*buy_rate/r.quantity;
            lots(lot_count).cost_complete:=TRUE;
          ELSE
            lots(lot_count).unit_cost_byn:=NULL;
            lots(lot_count).cost_complete:=FALSE;
          END IF;
        END;
      ELSE
        -- продажа: сначала списываем fifo-лоты, фиксируя возможную неполноту себестоимости или курса покупки
        DECLARE
          needed NUMBER:=r.quantity;
          taken NUMBER;
          consumed_cost NUMBER:=0;
          has_missing_basis BOOLEAN:=FALSE;
          has_bad_buy_fx BOOLEAN:=FALSE;
          bad_buy_tx_id VARCHAR2(32):=NULL;
          bad_buy_date VARCHAR2(32):=NULL;
          bad_buy_curr VARCHAR2(3):=NULL;
          sell_rate NUMBER;
          sell_rate_day DATE;
          sell_rate_src VARCHAR2(255);
          sell_date_str VARCHAR2(32):=TO_CHAR(r.tx_day,'YYYY-MM-DD');
          ev_obj JSON_OBJECT_T;
          proceeds_val NUMBER;
          gain_val NUMBER;
          issue_kind_val VARCHAR2(64):=NULL;
          is_complete BOOLEAN:=FALSE;
        BEGIN
          FOR j IN 1..lot_count LOOP
            IF lots(j).asset_hex=r.asset_hex AND lots(j).remaining_qty>0 AND needed>0 THEN
              taken:=LEAST(needed,lots(j).remaining_qty);
              lots(j).remaining_qty:=lots(j).remaining_qty-taken;
              needed:=needed-taken;
              IF lots(j).cost_complete THEN
                consumed_cost:=consumed_cost+taken*lots(j).unit_cost_byn;
              ELSE
                has_bad_buy_fx:=TRUE;
                IF bad_buy_tx_id IS NULL THEN
                  bad_buy_tx_id:=lots(j).buy_tx_id;
                  bad_buy_date:=lots(j).buy_date;
                  bad_buy_curr:=lots(j).buy_currency;
                END IF;
              END IF;
            END IF;
          END LOOP;

          IF needed>1e-12 THEN
            has_missing_basis:=TRUE;
          END IF;

          IF r.tx_year=p_tax_year THEN
            total_sell_events:=total_sell_events+1;
            fx_to_byn(r.currency,r.tx_day,sell_rate,sell_rate_day,sell_rate_src);

            IF sell_rate IS NULL THEN
              issue_kind_val:='missing_sell_fx';
              add_issue('missing_sell_fx','rates',r.tx_hex,NULL,sell_date_str,r.ticker,r.currency,
                'Нет курса '||r.currency||'/BYN на '||sell_date_str||' для продажи '||r.ticker||'.');
            END IF;

            IF has_missing_basis THEN
              IF issue_kind_val IS NULL THEN issue_kind_val:='missing_cost_basis'; END IF;
              add_issue('missing_cost_basis','trades',r.tx_hex,NULL,sell_date_str,r.ticker,r.currency,
                'Для продажи '||r.ticker||' от '||sell_date_str||' не хватает истории покупок FIFO.');
            END IF;

            IF has_bad_buy_fx THEN
              IF issue_kind_val IS NULL THEN issue_kind_val:='missing_buy_fx'; END IF;
              add_issue('missing_buy_fx','rates',bad_buy_tx_id,r.tx_hex,bad_buy_date,r.ticker,bad_buy_curr,
                'Нет курса '||bad_buy_curr||'/BYN на '||bad_buy_date||' для покупки '||r.ticker||', формирующей себестоимость FIFO.');
            END IF;

            is_complete:=(sell_rate IS NOT NULL) AND (NOT has_missing_basis) AND (NOT has_bad_buy_fx);
            ev_obj:=JSON_OBJECT_T();
            ev_obj.put('transaction_id',r.tx_hex);
            ev_obj.put('trade_date',TO_CHAR(SYS_EXTRACT_UTC(r.trade_date),'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
            ev_obj.put('ticker',r.ticker);
            ev_obj.put('instrument_type',r.inst_type);
            ev_obj.put('currency',r.currency);
            ev_obj.put('quantity',r.quantity);
            put_num(ev_obj,'fx_rate',sell_rate);
            put_str(ev_obj,'fx_rate_date',CASE WHEN sell_rate_day IS NOT NULL THEN TO_CHAR(sell_rate_day,'YYYY-MM-DD') ELSE NULL END);
            put_str(ev_obj,'fx_rate_source',sell_rate_src);
            ev_obj.put('used_fallback_rate',CASE WHEN sell_rate_day IS NOT NULL AND sell_rate_day<r.tx_day THEN TRUE ELSE FALSE END);
            ev_obj.put('complete',is_complete);
            put_str(ev_obj,'issue_kind',issue_kind_val);

            IF is_complete THEN
              complete_sell_events:=complete_sell_events+1;
              proceeds_val:=GREATEST(0,(r.gross_amount-r.fee_amount)*sell_rate);
              gain_val:=proceeds_val-consumed_cost;
              put_num(ev_obj,'proceeds_byn',ROUND(proceeds_val,2));
              put_num(ev_obj,'cost_byn',ROUND(consumed_cost,2));
              put_num(ev_obj,'gain_byn',ROUND(gain_val,2));

              IF r.inst_type='Cryptocurrency' THEN
                cry_proceeds:=cry_proceeds+proceeds_val;
                cry_cost:=cry_cost+consumed_cost;
                IF gain_val>=0 THEN cry_gains:=cry_gains+gain_val;
                ELSE cry_losses:=cry_losses+ABS(gain_val); END IF;
              ELSE
                sec_proceeds:=sec_proceeds+proceeds_val;
                sec_cost:=sec_cost+consumed_cost;
                IF gain_val>=0 THEN sec_gains:=sec_gains+gain_val;
                ELSE sec_losses:=sec_losses+ABS(gain_val); END IF;
              END IF;
            ELSE
              excluded_sell_events:=excluded_sell_events+1;
              IF sell_rate IS NOT NULL THEN
                put_num(ev_obj,'proceeds_byn',ROUND(GREATEST(0,(r.gross_amount-r.fee_amount)*sell_rate),2));
              ELSE
                ev_obj.put_null('proceeds_byn');
              END IF;
              ev_obj.put_null('cost_byn');
              ev_obj.put_null('gain_byn');
            END IF;

            events_arr.append(ev_obj);
          END IF;
        END;
      END IF;
    END LOOP;

    sec_base:=GREATEST(0,sec_gains-sec_losses);
    sec_tax:=compute_tiered_tax(profile_norm,sec_base);

    cry_base:=GREATEST(0,cry_gains-cry_losses);
    IF regime_norm='HTP_EXEMPT' THEN
      cry_tax:=0;
    ELSIF profile_norm='INDIVIDUAL' THEN
      cry_tax:=cry_base*0.13;
    ELSE
      cry_tax:=compute_tiered_tax(profile_norm,cry_base);
    END IF;

    total_base:=ROUND(sec_base+cry_base,2);
    total_tax:=ROUND(sec_tax+cry_tax,2);

    IF issues_arr.get_size>0 THEN
      status_value:='INCOMPLETE';
    ELSIF total_sell_events=0 THEN
      status_value:='NO_TAXABLE_EVENTS';
    ELSE
      status_value:='COMPLETE';
    END IF;

    sec_obj.put('proceeds_byn',ROUND(sec_proceeds,2));
    sec_obj.put('cost_byn',ROUND(sec_cost,2));
    sec_obj.put('gains_byn',ROUND(sec_gains,2));
    sec_obj.put('losses_byn',ROUND(sec_losses,2));
    sec_obj.put('taxable_base_byn',ROUND(sec_base,2));
    sec_obj.put('tax_due_byn',ROUND(sec_tax,2));

    cry_obj.put('proceeds_byn',ROUND(cry_proceeds,2));
    cry_obj.put('cost_byn',ROUND(cry_cost,2));
    cry_obj.put('gains_byn',ROUND(cry_gains,2));
    cry_obj.put('losses_byn',ROUND(cry_losses,2));
    cry_obj.put('taxable_base_byn',ROUND(cry_base,2));
    cry_obj.put('tax_due_byn',ROUND(cry_tax,2));
    cry_obj.put('exempt_applied',regime_norm='HTP_EXEMPT');

    rule_obj.put('version',
      CASE profile_norm
        WHEN 'INDIVIDUAL' THEN 'BY-PIT-'||TO_CHAR(p_tax_year)
        WHEN 'INDIVIDUAL_ENTREPRENEUR' THEN 'BY-IP-'||TO_CHAR(p_tax_year)
        ELSE 'BY-PROFIT-'||TO_CHAR(p_tax_year)
      END);
    rule_obj.put('base_rate_percent',CASE profile_norm WHEN 'INDIVIDUAL' THEN 13 ELSE 20 END);
    rule_obj.put('first_threshold_byn',CASE profile_norm WHEN 'INDIVIDUAL' THEN 350000 WHEN 'INDIVIDUAL_ENTREPRENEUR' THEN 500000 ELSE 0 END);
    rule_obj.put('second_threshold_byn',CASE profile_norm WHEN 'INDIVIDUAL' THEN 600000 ELSE 0 END);
    rule_obj.put('disclaimer','Расчёт выполнен в Oracle PL/SQL в BYN по курсам НБРБ и правилам НК РБ. Носит справочный характер и не заменяет декларацию.');

    root_obj.put('tax_year',p_tax_year);
    root_obj.put('profile',profile_norm);
    root_obj.put('crypto_regime',regime_norm);
    root_obj.put('currency','BYN');
    root_obj.put('status',status_value);
    root_obj.put('total_sell_events',total_sell_events);
    root_obj.put('complete_sell_events',complete_sell_events);
    root_obj.put('excluded_sell_events',excluded_sell_events);
    root_obj.put('available_taxable_base_byn',total_base);
    root_obj.put('available_tax_due_byn',total_tax);
    root_obj.put('securities',sec_obj);
    root_obj.put('crypto',cry_obj);
    root_obj.put('issues_count',issues_arr.get_size);
    root_obj.put('issues',issues_arr);
    root_obj.put('events',events_arr);
    root_obj.put('rule_set',rule_obj);

    p_result:=root_obj.to_clob;
  END;
END pkg_tax;
/

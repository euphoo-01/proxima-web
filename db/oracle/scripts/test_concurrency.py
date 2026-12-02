#!/usr/bin/env python3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import secrets
import subprocess
import uuid

root = Path(__file__).resolve().parents[3]
owner = uuid.uuid4().hex.upper()
token = secrets.token_hex(32).upper()
portfolio = None


def sql(text, must_succeed=True):
    prefix = ('WHENEVER OSERROR EXIT FAILURE\nWHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK\n'
              'ALTER SESSION SET CONTAINER=FREEPDB1;\nALTER SESSION SET CURRENT_SCHEMA=PROXIMA_OWNER;\n'
              'SET SERVEROUTPUT ON\nSET FEEDBACK OFF\nSET HEADING OFF\nSET PAGESIZE 0\n')
    result = subprocess.run(['docker', 'compose', '--env-file', '.env.oracle', '-f', 'docker-compose.oracle.yml',
                             'exec', '-T', 'oracle', 'sqlplus', '-s', '/', 'as', 'sysdba'],
                            input=prefix + text + '\nEXIT;\n', text=True, capture_output=True, cwd=root, timeout=30)
    result.stdout = result.stdout.replace(token, '[redacted]')
    result.stderr = result.stderr.replace(token, '[redacted]')
    if must_succeed and result.returncode:
        raise RuntimeError(result.stdout + result.stderr)
    return result


try:
    setup = sql(f"""
DECLARE p RAW(16); t RAW(16);
BEGIN
  INSERT INTO users(id,login,display_name,role,password_hash,account_status)
    VALUES(HEXTORAW('{owner}'),'race-{owner}','Concurrent calls','PrivateInvestor','not-a-login-credential','Active');
  INSERT INTO auth_sessions(user_id,token_hash,expires_at)
    VALUES(HEXTORAW('{owner}'),DBMS_CRYPTO.HASH(HEXTORAW('{token}'),DBMS_CRYPTO.HASH_SH256),
      SYSTIMESTAMP+INTERVAL '1' HOUR);
  pkg_ledger.create_portfolio(HEXTORAW('{owner}'),'Concurrent calls','USD',p);
  pkg_ledger.post_cash(HEXTORAW('{owner}'),p,'Deposit',TIMESTAMP '2026-01-01 12:00:00 UTC',10000,'USD',0,t);
  pkg_portfolios.post_trade_entry('{token}',p,HEXTORAW('00000000000000000000000000000001'),
    'Buy',TIMESTAMP '2026-01-02 12:00:00 UTC',4.25,100,4.25,t);
  pkg_portfolios.post_trade_entry('{token}',p,HEXTORAW('00000000000000000000000000000001'),
    'Buy',TIMESTAMP '2026-01-02 12:00:00 UTC',5.75,120,5.75,t);
  DBMS_OUTPUT.PUT_LINE('PORTFOLIO:'||RAWTOHEX(p));
  COMMIT;
END;
/
""")
    match = re.search(r'PORTFOLIO:([0-9A-F]{32})', setup.stdout)
    if match is None:
        raise RuntimeError('Fixture identifier not returned: ' + setup.stdout + setup.stderr)
    portfolio = match.group(1)

    def sell(day, delay):
        return sql(f"""
DECLARE t RAW(16);
BEGIN
  pkg_portfolios.post_trade_entry('{token}',HEXTORAW('{portfolio}'),
    HEXTORAW('00000000000000000000000000000001'),'Sell',
    TIMESTAMP '2026-01-0{day} 12:00:00 UTC',7,150,7,t);
  DBMS_SESSION.SLEEP({delay});
  COMMIT;
END;
/
""", must_succeed=False)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(sell, 3, 2)
        second = pool.submit(sell, 4, 0)
        results = [first.result(), second.result()]
    if sum(r.returncode == 0 for r in results) != 1:
        raise RuntimeError('Exactly one concurrent sale must succeed: ' + '\n'.join(r.stdout for r in results))
    failed = next(r for r in results if r.returncode)
    if 'ORA-20108' not in failed.stdout:
        raise RuntimeError('Failure must be insufficient instrument balance: ' + failed.stdout)
    sql(f"""
DECLARE
  positions SYS_REFCURSOR; balances SYS_REFCURSOR; results SYS_REFCURSOR;
  complete NUMBER; row_id VARCHAR2(32); asset_id VARCHAR2(32); ticker VARCHAR2(255); title VARCHAR2(255);
  currency_value VARCHAR2(3); quantity_value NUMBER; average_cost NUMBER; archived NUMBER;
  time_value TIMESTAMP WITH TIME ZONE; proceeds NUMBER; cost NUMBER; profit NUMBER; balance NUMBER;
  legacy_id RAW(16):=SYS_GUID(); submitted RAW(16); rejection NUMBER; found_legacy BOOLEAN:=FALSE;
BEGIN
  pkg_portfolios.get_trade_activity('{token}',HEXTORAW('{portfolio}'),complete,positions,balances,results);
  FETCH positions INTO row_id,ticker,title,currency_value,quantity_value,average_cost,archived;
  IF complete<>1 OR positions%NOTFOUND OR ticker<>'AAPL' OR quantity_value<>3 OR average_cost<>121 THEN
    RAISE_APPLICATION_ERROR(-20990,'Expected three remaining units with average FIFO cost of 121');
  END IF;
  CLOSE positions;
  FETCH balances INTO currency_value,balance;
  IF balances%NOTFOUND OR currency_value<>'USD' OR balance<>9918 THEN
    RAISE_APPLICATION_ERROR(-20991,'Expected USD 9918 after commission');
  END IF;
  CLOSE balances;
  FETCH results INTO row_id,asset_id,currency_value,time_value,proceeds,cost,profit;
  IF results%NOTFOUND OR proceeds<>1043 OR ABS(cost-762)>0.0000000001 OR ABS(profit-281)>0.0000000001 THEN
    RAISE_APPLICATION_ERROR(-20992,'Expected proceeds 1043, FIFO cost 762 and profit 281');
  END IF;
  FETCH results INTO row_id,asset_id,currency_value,time_value,proceeds,cost,profit;
  IF results%FOUND THEN RAISE_APPLICATION_ERROR(-20993,'Expected exactly one committed sale'); END IF;
  CLOSE results;

  INSERT INTO assets(id,portfolio_id,instrument_id,quantity,average_buy_price)
    VALUES(legacy_id,HEXTORAW('{portfolio}'),HEXTORAW('00000000000000000000000000000004'),0.5,30);
  pkg_portfolios.get_trade_activity('{token}',HEXTORAW('{portfolio}'),complete,positions,balances,results);
  LOOP
    FETCH positions INTO row_id,ticker,title,currency_value,quantity_value,average_cost,archived;
    EXIT WHEN positions%NOTFOUND;
    IF row_id=RAWTOHEX(legacy_id) THEN
      found_legacy:=quantity_value=0.5 AND average_cost IS NULL;
    END IF;
  END LOOP;
  CLOSE positions;
  CLOSE balances;
  FETCH results INTO row_id,asset_id,currency_value,time_value,proceeds,cost,profit;
  IF complete<>0 OR NOT found_legacy OR results%FOUND THEN
    RAISE_APPLICATION_ERROR(-20994,'Legacy position must remain visible without a fabricated cost or FIFO result');
  END IF;
  CLOSE results;
  BEGIN
    pkg_portfolios.post_trade_entry('{token}',HEXTORAW('{portfolio}'),
      HEXTORAW('00000000000000000000000000000004'),'Sell',
      TIMESTAMP '2026-01-04 13:00:00 UTC',0.25,40,0,submitted);
    rejection:=0;
  EXCEPTION WHEN OTHERS THEN rejection:=SQLCODE;
  END;
  SELECT quantity INTO quantity_value FROM assets WHERE id=legacy_id;
  IF rejection<>-20408 OR quantity_value<>0.5 THEN
    RAISE_APPLICATION_ERROR(-20995,'Incomplete opening history must reject the trade without changing quantity');
  END IF;
  ROLLBACK;
END;
/
""")
    print('PASS concurrent_fifo_sales: fractional lots, commissions, one committed sale and unknown basis preserved')
    sql(f"""
DECLARE t RAW(16);
BEGIN
  pkg_portfolios.post_cash_entry('{token}',HEXTORAW('{portfolio}'),'Deposit',
    TIMESTAMP '2026-01-05 09:00:00 +03:00',100,' eur ',t);
  COMMIT;
END;
/
""")

    def withdraw(delay):
        return sql(f"""
DECLARE t RAW(16);
BEGIN
  pkg_portfolios.post_cash_entry('{token}',HEXTORAW('{portfolio}'),'Withdrawal',
    TIMESTAMP '2026-01-05 09:00:00 +03:00',70,'EUR',t);
  DBMS_SESSION.SLEEP({delay});
  COMMIT;
END;
/
""", must_succeed=False)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(withdraw, 2)
        second = pool.submit(withdraw, 0)
        results = [first.result(), second.result()]
    if sum(result.returncode == 0 for result in results) != 1:
        raise RuntimeError('Exactly one concurrent cash withdrawal must succeed')
    failed = next(result for result in results if result.returncode)
    if 'ORA-20109' not in (failed.stdout + failed.stderr):
        raise RuntimeError('The rejected withdrawal must report insufficient cash')

    sql(f"""
DECLARE
  balances SYS_REFCURSOR; operations SYS_REFCURSOR; currency_value VARCHAR2(3);
  amount_value NUMBER; row_id VARCHAR2(32); type_value VARCHAR2(255); date_value TIMESTAMP WITH TIME ZONE;
  eur_balance NUMBER; n NUMBER;
BEGIN
  pkg_portfolios.get_cash_activity('{token}',HEXTORAW('{portfolio}'),balances,operations);
  LOOP
    FETCH balances INTO currency_value,amount_value;
    EXIT WHEN balances%NOTFOUND;
    IF currency_value='EUR' THEN eur_balance:=amount_value; END IF;
  END LOOP;
  CLOSE balances;
  IF eur_balance IS NULL OR eur_balance<>30 THEN
    RAISE_APPLICATION_ERROR(-20990,'Expected remaining EUR balance of 30');
  END IF;
  FETCH operations INTO row_id,type_value,date_value,currency_value,amount_value;
  IF operations%NOTFOUND OR type_value<>'Withdrawal' OR currency_value<>'EUR' OR amount_value<>70
    OR date_value<>TIMESTAMP '2026-01-05 09:00:00 +03:00' THEN
    RAISE_APPLICATION_ERROR(-20991,'Expected committed withdrawal first at coincident timestamp');
  END IF;
  FETCH operations INTO row_id,type_value,date_value,currency_value,amount_value;
  IF operations%NOTFOUND OR type_value<>'Deposit' OR currency_value<>'EUR' OR amount_value<>100 THEN
    RAISE_APPLICATION_ERROR(-20992,'Expected original deposit with original amount and currency');
  END IF;
  CLOSE operations;
  SELECT COUNT(*) INTO n FROM audit_log WHERE user_id=HEXTORAW('{owner}') AND action='CashPosted'
    AND JSON_VALUE(metadata_json,'$.after.currency')='EUR';
  IF n<>2 THEN RAISE_APPLICATION_ERROR(-20993,'Expected audit only of committed EUR entries'); END IF;
END;
/
""")
    print('PASS concurrent_cash_withdrawals: one committed withdrawal, one rejected, EUR 30 remains')
    def correct_cash(kind, amount, delay):
        return sql(f"""
DECLARE t RAW(16); d TIMESTAMP WITH TIME ZONE; position NUMBER;
BEGIN
  SELECT id,trade_date,operation_order INTO t,d,position FROM transactions
    WHERE portfolio_id=HEXTORAW('{portfolio}') AND currency='EUR' AND type='{kind}';
  pkg_portfolios.correct_history_entry('{token}',HEXTORAW('{portfolio}'),t,d,0,0,{amount},0,position);
  DBMS_SESSION.SLEEP({delay});
  COMMIT;
END;
/
""", must_succeed=False)

    with ThreadPoolExecutor(max_workers=2) as pool:
        deposit = pool.submit(correct_cash, 'Deposit', 80, 2)
        withdrawal = pool.submit(correct_cash, 'Withdrawal', 90, 0)
        results = [deposit.result(), withdrawal.result()]
    if sum(result.returncode == 0 for result in results) != 1:
        raise RuntimeError('Exactly one concurrent correction must succeed')
    failed = next(result for result in results if result.returncode)
    if 'ORA-20109' not in (failed.stdout + failed.stderr):
        raise RuntimeError('The rejected correction must report the historical cash shortfall')
    sql(f"""
DECLARE n NUMBER; total NUMBER;
BEGIN
  SELECT SUM(CASE WHEN type='Deposit' THEN gross_amount ELSE -gross_amount END) INTO total FROM transactions
    WHERE portfolio_id=HEXTORAW('{portfolio}') AND currency='EUR';
  SELECT COUNT(*) INTO n FROM audit_log WHERE user_id=HEXTORAW('{owner}') AND action='TransactionUpdated';
  IF total IS NULL OR total<>10 OR n<>1 THEN
    RAISE_APPLICATION_ERROR(-20996,'Exactly one correction must persist with EUR 10 and one audit entry');
  END IF;
END;
/
""")
    print('PASS concurrent_history_corrections: one committed correction, EUR 10 and one audit entry')
finally:
    sql(f"""
DELETE FROM transactions WHERE portfolio_id IN (SELECT id FROM portfolios WHERE owner_user_id=HEXTORAW('{owner}'));
DELETE FROM assets WHERE portfolio_id IN (SELECT id FROM portfolios WHERE owner_user_id=HEXTORAW('{owner}'));
DELETE FROM audit_log WHERE user_id=HEXTORAW('{owner}');
DELETE FROM portfolios WHERE owner_user_id=HEXTORAW('{owner}');
DELETE FROM auth_sessions WHERE user_id=HEXTORAW('{owner}');
DELETE FROM users WHERE id=HEXTORAW('{owner}');
COMMIT;
""")

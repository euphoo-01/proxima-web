WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
-- Keep the existing BTC/USD instrument with its current identifier and currency.
MERGE INTO instruments existing
USING (SELECT 'BTC/EUR' AS ticker,'Bitcoin / Euro' AS name,'Cryptocurrency' AS type,
  'EUR' AS currency,'Binance' AS exchange FROM dual) entry
ON (existing.ticker=entry.ticker AND existing.currency=entry.currency AND existing.exchange=entry.exchange)
WHEN NOT MATCHED THEN INSERT(ticker,name,type,currency,exchange)
VALUES(entry.ticker,entry.name,entry.type,entry.currency,entry.exchange);
COMMIT;

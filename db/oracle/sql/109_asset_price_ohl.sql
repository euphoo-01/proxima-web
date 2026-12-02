WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
DECLARE
  n PLS_INTEGER;
BEGIN
  FOR col IN (SELECT column_value AS name FROM TABLE(sys.odcivarchar2list('OPEN_PRICE','HIGH_PRICE','LOW_PRICE'))) LOOP
    SELECT COUNT(*) INTO n FROM all_tab_columns WHERE owner='PROXIMA_OWNER'
      AND table_name='ASSET_PRICES' AND column_name=col.name;
    IF n=0 THEN
      EXECUTE IMMEDIATE 'ALTER TABLE proxima_owner.asset_prices ADD '||col.name||' NUMBER(28,10)';
    END IF;
  END LOOP;
  SELECT COUNT(*) INTO n FROM all_constraints WHERE owner='PROXIMA_OWNER'
    AND table_name='ASSET_PRICES' AND constraint_name='CK_ASSET_PRICES_OHL';
  IF n=0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE proxima_owner.asset_prices ADD CONSTRAINT ck_asset_prices_ohl CHECK (
    (open_price IS NULL AND high_price IS NULL AND low_price IS NULL)
    OR (open_price IS NOT NULL AND high_price IS NOT NULL AND low_price IS NOT NULL
      AND bar_open_time_utc IS NOT NULL AND low_price>0
      AND open_price BETWEEN low_price AND high_price AND price BETWEEN low_price AND high_price))';
  END IF;
END;
/

WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
DECLARE
  n PLS_INTEGER;
BEGIN
  SELECT COUNT(*) INTO n FROM all_tab_columns
    WHERE owner='PROXIMA_OWNER' AND table_name='ASSET_PRICES' AND column_name='BAR_OPEN_TIME_UTC';
  IF n=0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE proxima_owner.asset_prices ADD bar_open_time_utc TIMESTAMP WITH TIME ZONE';
  END IF;

  SELECT COUNT(*) INTO n FROM all_tab_columns
    WHERE owner='PROXIMA_OWNER' AND table_name='ASSET_PRICES' AND column_name='VOLUME';
  IF n=0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE proxima_owner.asset_prices ADD volume NUMBER(28,10)';
  END IF;

  SELECT COUNT(*) INTO n FROM all_constraints WHERE owner='PROXIMA_OWNER'
    AND table_name='ASSET_PRICES' AND constraint_name='CK_ASSET_PRICES_BAR_METADATA';
  IF n=0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE proxima_owner.asset_prices ADD CONSTRAINT ck_asset_prices_bar_metadata
      CHECK ((bar_open_time_utc IS NULL OR bar_open_time_utc < price_time_utc)
        AND (volume IS NULL OR (volume >= 0 AND bar_open_time_utc IS NOT NULL)))';
  END IF;
END;
/

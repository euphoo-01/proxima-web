WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
GRANT EXECUTE ON proxima_owner.pkg_auth TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_portfolios TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_admin TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_workspace TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_csv TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_duplicates TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_market TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_analytics TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_tax TO proxima_api_role;
GRANT EXECUTE ON proxima_owner.pkg_ml TO proxima_api_role;

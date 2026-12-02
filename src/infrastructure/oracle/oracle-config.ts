import fs from 'node:fs';
import path from 'node:path';

export interface OracleConfig {
  user: string;
  password: string;
  connectString: string;
}

// парсим .env.oracle только в локальном dev-режиме, чтобы не светить и не дублировать пароли руками
function readLocalOracleFallback(): { password?: string; port?: string } {
  const envPath = path.resolve(process.cwd(), '.env.oracle');
  if (!fs.existsSync(envPath)) {
    return {};
  }

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  const parsed: Record<string, string> = {};
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const rawValue = trimmed.slice(eqIndex + 1).trim();
    parsed[key] = rawValue.replace(/^['"]|['"]$/g, '');
  }

  return {
    password: parsed.ORACLE_APP_PASSWORD,
    port: parsed.ORACLE_PORT,
  };
}

export function getOracleConfig(): OracleConfig | null {
  const user = process.env.ORACLE_USER?.trim() || 'PROXIMA_APP';
  let password = process.env.ORACLE_PASSWORD?.trim() ?? '';
  let connectString = process.env.ORACLE_CONNECT_STRING?.trim() ?? '';

  if (!password || !connectString) {
    const fallback = readLocalOracleFallback();
    if (!password && fallback.password) {
      password = fallback.password;
    }
    if (!connectString) {
      const port = fallback.port || '1521';
      connectString = `127.0.0.1:${port}/FREEPDB1`;
    }
  }

  if (!password) {
    return null;
  }

  return { user, password, connectString };
}

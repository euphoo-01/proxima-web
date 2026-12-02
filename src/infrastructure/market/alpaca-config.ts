import fs from 'node:fs';
import path from 'node:path';

export interface AlpacaCredentials {
  keyId: string;
  secretKey: string;
}

function readLocalAlpacaFallback(): Partial<AlpacaCredentials> {
  const envPath = path.resolve(process.cwd(), '.env.alpaca');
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
    keyId: parsed.APCA_API_KEY_ID,
    secretKey: parsed.APCA_API_SECRET_KEY,
  };
}

export function getAlpacaCredentials(): AlpacaCredentials | null {
  let keyId = process.env.APCA_API_KEY_ID?.trim() ?? '';
  let secretKey = process.env.APCA_API_SECRET_KEY?.trim() ?? '';

  if (!keyId || !secretKey) {
    const fallback = readLocalAlpacaFallback();
    if (!keyId && fallback.keyId) keyId = fallback.keyId;
    if (!secretKey && fallback.secretKey) secretKey = fallback.secretKey;
  }

  if (!keyId || !secretKey) {
    return null;
  }

  return { keyId, secretKey };
}

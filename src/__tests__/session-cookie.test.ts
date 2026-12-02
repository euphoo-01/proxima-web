import { describe, expect, it } from 'vitest';
import type { AuthSession } from '@/domain/auth/types';
import { decodeSessionCookie, encodeSessionCookie } from '@/infrastructure/auth/session-cookie';

const TEST_SECRET = '0123456789abcdef0123456789abcdef';

describe('Signed httpOnly session cookie', () => {
  const sampleSession: AuthSession = {
    token: 'CD'.repeat(32),
    identity: {
      userId: 'AABBCCDDEEFF00112233445566778899',
      login: 'investor_01',
      displayName: 'Инвестор',
      role: 'PrivateInvestor',
    },
  };

  it('корректно кодирует и проверяет валидную куку', () => {
    const encoded = encodeSessionCookie(sampleSession, TEST_SECRET);
    const decoded = decodeSessionCookie(encoded, TEST_SECRET);

    expect(decoded).toEqual(sampleSession);
  });

  it('отклоняет подделанную подпись или изменённый payload', () => {
    const encoded = encodeSessionCookie(sampleSession, TEST_SECRET);
    const [payload, sig] = encoded.split('.');
    const tamperedPayload = `${payload?.slice(0, -1)}X`;

    expect(decodeSessionCookie(`${tamperedPayload}.${sig}`, TEST_SECRET)).toBeNull();
    expect(decodeSessionCookie(encoded, 'wrong-secret-0123456789abcdef')).toBeNull();
    expect(decodeSessionCookie('malformed', TEST_SECRET)).toBeNull();
  });
});

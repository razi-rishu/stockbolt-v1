import { describe, expect, it } from 'vitest';
import { friendlyError } from '@/lib/error-message';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

describe('friendlyError — what went wrong and how to fix it', () => {
  it('names the usual causes', () => {
    expect(friendlyError(new TypeError('Failed to fetch')).what).toBe('uiState.err_network');
    expect(friendlyError({ message: 'x' }, false).what).toBe('uiState.err_network');
    expect(friendlyError({ code: '42501', message: 'permission denied for table invoices' }).what).toBe('uiState.err_permission');
    expect(friendlyError({ code: '23505', message: 'duplicate key' }).what).toBe('uiState.err_duplicate');
    expect(friendlyError({ code: 'PGRST116', message: 'no rows' }).what).toBe('uiState.err_not_found');
    expect(friendlyError({ status: 503, message: 'down' }).what).toBe('uiState.err_server');
  });

  it("keeps the database's own sentence for a rule it enforces", () => {
    const f = friendlyError({ code: 'P0001', message: 'Customer is required.' });
    expect(f.what).toBe('uiState.err_rule');
    expect(f.detail).toBe('Customer is required.');
    expect(friendlyError({ code: 'P0001', message: 'Date 2026-01-03 is in a locked period' }).what).toBe('uiState.err_locked');
  });

  it('has an English and Arabic text for every message', () => {
    const keys = ['network', 'permission', 'not_found', 'duplicate', 'locked', 'rule', 'server', 'unknown'];
    const e = (en as unknown as { uiState: Record<string, string> }).uiState;
    const a = (ar as unknown as { uiState: Record<string, string> }).uiState;
    for (const k of keys) for (const p of ['err_', 'fix_']) {
      expect(e[p + k], p + k).toBeTruthy();
      expect(a[p + k], p + k).toBeTruthy();
    }
  });
});

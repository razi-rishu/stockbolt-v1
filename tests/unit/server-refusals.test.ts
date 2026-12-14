import { describe, it, expect } from 'vitest';
import { parseRefusal, REFUSAL_CODES } from '@/lib/server-refusals';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

describe('server refusals (phase205–211)', () => {
  it('finds the code and sentence after the adapter context', () => {
    expect(parseRefusal('invoices.void: settle: INV-1002 has REC-1002 applied to it. Void or reopen those first.'))
      .toEqual({ code: 'settle', sentence: 'INV-1002 has REC-1002 applied to it. Void or reopen those first.' });
  });

  it('works without a context prefix', () => {
    expect(parseRefusal('posted_doc: a confirmed document cannot be changed. Reopen or void it instead.')?.code)
      .toBe('posted_doc');
  });

  it('ignores other errors, including ones that merely contain a code word', () => {
    expect(parseRefusal('invoices.create: duplicate key value violates unique constraint')).toBeNull();
    expect(parseRefusal('journal entry not found')).toBeNull();
    expect(parseRefusal('')).toBeNull();
  });

  it('has an English and an Arabic sentence for every code', () => {
    const e = (en as unknown as { serverRefusal: Record<string, string> }).serverRefusal;
    const a = (ar as unknown as { serverRefusal: Record<string, string> }).serverRefusal;
    for (const code of REFUSAL_CODES) {
      expect(e[code], `en ${code}`).toBeTruthy();
      expect(a[code], `ar ${code}`).toBeTruthy();
    }
  });
});

import { describe, it, expect } from 'vitest';
import { customerFacingLines } from '@/lib/statement-lines';

describe('customerFacingLines (statement sent to the customer)', () => {
  it('drops edited/voided pairs and advance applications, keeps the closing balance', () => {
    const lines = [
      { id: 'inv-old', balance: 110, is_reversed: true },          // first version of the invoice
      { id: 'rev',     balance: 100, is_reversal: true },          // its reversal
      { id: 'inv',     balance: 220 },                             // the edited invoice
      { id: 'adv1',    balance: 170, source_type: 'advance_application' },
      { id: 'adv2',    balance: 220, source_type: 'advance_application' },
      { id: 'pay',     balance: 170 },                             // payment of 50
    ];
    const out = customerFacingLines(lines, 100);
    expect(out.map(l => [l.id, l.balance])).toEqual([['inv', 220], ['pay', 170]]);
    expect(out[out.length - 1]!.balance).toBe(lines[lines.length - 1]!.balance);
  });

  it('works for a supplier, where credits raise the balance', () => {
    const out = customerFacingLines([{ balance: 500 }, { balance: 300, is_reversed: true }, { balance: 500, is_reversal: true }, { balance: 200 }], 0);
    expect(out.map(l => l.balance)).toEqual([500, 200]);
  });
});

import { describe, expect, it } from 'vitest';
import { isSettled, orderAwaitsGoods } from '@/lib/doc-actions';
import { deliveryFromInvoice } from '@/modules/print/_signature/adapters';

describe('what a document still offers', () => {
  it('asks for money only while some is owed', () => {
    expect(isSettled(105, 0)).toBe(false);
    expect(isSettled(105, 100)).toBe(false);
    expect(isSettled(105, 105)).toBe(true);
    expect(isSettled(0.3, 0.1 + 0.2)).toBe(true);
  });

  it('never bills a received order directly: that would add the stock twice', () => {
    expect(['draft', 'sent', 'partially_received'].every(orderAwaitsGoods)).toBe(true);
    expect(['received', 'closed', 'void'].some(orderAwaitsGoods)).toBe(false);
  });
});

describe('delivery note from an invoice', () => {
  const invoice = { invoice_number: 'INV-7', date: '2026-12-17', status: 'confirmed', currency: 'AED', total_amount: 210, tax_amount: 10, subtotal: 200 };
  const item = (product_id: string | null, description: string) => ({ product_id, description, quantity: 2, unit_price: 50, tax_rate: 5, tax_amount: 5, line_total: 105 });
  const products = [{ id: 'p', name: 'Pump', sku: 'P1', type: 'goods' }, { id: 's', name: 'Fitting', sku: 'S1', type: 'service' }];
  const make = (items: unknown[]) => deliveryFromInvoice({ invoice, items, products, contact: null, company: null, paidAmount: 210 } as never);

  it('lists the goods with quantities and no money', () => {
    const d = make([item('p', 'Pump'), item('s', 'Fitting')])!;
    expect(d.type).toBe('delivery_note');
    expect(d.hide_amounts).toBe(true);
    expect(d.number).toBe('INV-7');
    expect(d.items.map((l) => [l.index, l.description, l.quantity, l.unit_price, l.line_total])).toEqual([[1, 'Pump', 2, 0, 0]]);
    expect([d.grand_total, d.tax_total, d.paid_amount, d.balance_due, d.vat_breakdown?.length]).toEqual([0, 0, 0, 0, 0]);
    expect(d.qr_payload).toBeNull();
  });

  it('is not offered when only services were sold', () => {
    expect(make([item('s', 'Fitting')])).toBeNull();
  });
});

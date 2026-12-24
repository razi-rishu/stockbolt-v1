/**
 * phase227 — a contact's credit (advances and overpayments with money left)
 * and applying it to many invoices or bills in one step.
 */
import type { CreditApplyResult, CreditSource, DataAdapter } from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

export function creditsApi(ctx: AdapterContext): DataAdapter['credits'] {
  const { client } = ctx;
  return {
    async listSources(company_id, contact_id, side): Promise<CreditSource[]> {
      const { data: pays, error } = await client.from('payments')
        .select('id, payment_number, date, currency, amount, created_at')
        .eq('company_id', company_id)
        .eq('contact_id', contact_id)
        .eq('type', side === 'vendor' ? 'outbound' : 'inbound')
        .eq('status', 'confirmed')
        .is('source_doc_type', null)          // refunds are never credit
        .order('date', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(500);
      assertNoError(error, 'credits.listSources payments');
      const rows = pays ?? [];
      if (rows.length === 0) return [];

      const { data: allocs, error: aErr } = await client.from('payment_allocations')
        .select('payment_id, amount_applied')
        .eq('company_id', company_id)
        .in('payment_id', rows.map(r => r.id));
      assertNoError(aErr, 'credits.listSources allocations');
      const used: Record<string, number> = {};
      for (const a of allocs ?? []) used[a.payment_id] = (used[a.payment_id] ?? 0) + Number(a.amount_applied);

      return rows
        .map(r => ({
          id: r.id,
          payment_number: r.payment_number,
          date: r.date,
          currency: r.currency,
          amount: Number(r.amount),
          money_left: Number(r.amount) - (used[r.id] ?? 0),
        }))
        .filter(r => r.money_left > 0.0005);
    },

    async apply(side, contact_id, lines, payment_ids): Promise<CreditApplyResult> {
      const p_lines = lines.map(l => ({ doc_id: l.doc_id, amount: l.amount }));
      const ids = payment_ids && payment_ids.length > 0 ? payment_ids : null;
      const { data, error } = side === 'vendor'
        ? await client.rpc('apply_vendor_credits', { p_supplier_id: contact_id, p_lines, p_payment_ids: ids })
        : await client.rpc('apply_customer_credits', { p_customer_id: contact_id, p_lines, p_payment_ids: ids });
      assertNoError(error, 'credits.apply');
      return data as unknown as CreditApplyResult;
    },
  };
}

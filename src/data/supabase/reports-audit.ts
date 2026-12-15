/** Audit log and document activity. */
import type {
  ActivityDocKind, ActivityFollowOn, AuditLogLine, DataAdapter, DocumentActivity,
  ReversalTrailLine,
} from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

export function auditReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getAuditLog' | 'getEntityAuditLog' | 'getDocumentActivity' | 'getReversalTrail'> {
  const { client } = ctx;
  return {
    async getAuditLog(company_id, params): Promise<AuditLogLine[]> {
      let q = client
        .from('audit_logs')
        .select('id, created_at, user_id, action, entity_type, entity_id, old_data, new_data, profiles(email)')
        .eq('company_id', company_id)
        .order('created_at', { ascending: false })
        .limit(params.limit ?? 500);
      if (params.from) q = q.gte('created_at', params.from);
      if (params.to)   q = q.lte('created_at', params.to + 'T23:59:59');
      const { data, error } = await q;
      assertNoError(error, 'getAuditLog');
      return (data ?? []).map(r => {
        const profile = r.profiles as unknown as { email: string } | null;
        return {
          id: r.id, created_at: r.created_at as string,
          user_id: r.user_id, user_email: profile?.email ?? r.user_id,
          action: r.action, entity_type: r.entity_type, entity_id: r.entity_id,
          old_values: r.old_data as Record<string, unknown> | null,
          new_values: r.new_data as Record<string, unknown> | null,
        };
      });
    },

    async getEntityAuditLog(company_id, entity_type, entity_id, limit): Promise<AuditLogLine[]> {
      // Per-document activity feed. Same shape as getAuditLog but
      // filtered to a single (entity_type, entity_id).
      const { data, error } = await client
        .from('audit_logs')
        .select('id, created_at, user_id, action, entity_type, entity_id, old_data, new_data, profiles(email)')
        .eq('company_id', company_id)
        .eq('entity_type', entity_type)
        .eq('entity_id', entity_id)
        .order('created_at', { ascending: false })
        .limit(limit ?? 100);
      assertNoError(error, 'getEntityAuditLog');
      return (data ?? []).map(r => {
        const profile = r.profiles as unknown as { email: string } | null;
        return {
          id: r.id, created_at: r.created_at as string,
          user_id: r.user_id, user_email: profile?.email ?? r.user_id,
          action: r.action, entity_type: r.entity_type, entity_id: r.entity_id,
          old_values: r.old_data as Record<string, unknown> | null,
          new_values: r.new_data as Record<string, unknown> | null,
        };
      });
    },

    async getDocumentActivity(company_id, kind, id): Promise<DocumentActivity> {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the table and its columns are picked from the document kind
      const db = client as any;
      type Row = Record<string, unknown>;
      const TABLE: Record<ActivityDocKind, string> = {
        quote: 'sales_quotes', sales_order: 'sales_orders', delivery_note: 'delivery_notes', invoice: 'invoices', customer_payment: 'payments', credit_note: 'credit_notes',
        purchase_order: 'purchase_orders', goods_receipt: 'goods_receipts', vendor_bill: 'vendor_bills',
        vendor_payment: 'payments', debit_note: 'debit_notes', expense: 'expenses', journal_entry: 'journal_entries', stock_repack: 'stock_repacks',
      };
      // The posting functions log a few documents under more than one name
      // (expense / expenses, payment / vendor_payment, refunds).
      const AUDIT: Record<ActivityDocKind, string[]> = {
        quote: ['sales_quote'], sales_order: ['sales_order'], delivery_note: ['delivery_note'], invoice: ['invoice'],
        customer_payment: ['payment', 'customer_refund', 'customer_credit_refund'],
        credit_note: ['credit_note'], purchase_order: ['purchase_order'], goods_receipt: ['goods_receipt'],
        vendor_bill: ['vendor_bill'],
        vendor_payment: ['vendor_payment', 'payment', 'vendor_refund', 'vendor_credit_refund'],
        debit_note: ['debit_note'], expense: ['expense', 'expenses'], journal_entry: ['journal_entry'], stock_repack: ['stock_repack'],
      };
      const run = async (q: PromiseLike<{ data: unknown; error: unknown }>, what: string): Promise<Row[]> => {
        const { data, error } = await q;
        assertNoError(error as Error | null, `getDocumentActivity ${what}`);
        return (data ?? []) as Row[];
      };
      const str = (v: unknown) => (v == null ? null : String(v));
      const num = (v: unknown) => (v == null ? null : Number(v));

      const [head] = await run(db.from(TABLE[kind]).select('created_at, created_by').eq('id', id).limit(1), 'head');
      const auditRows = await run(db.from('audit_logs')
        .select('id, created_at, user_id, action, entity_type, entity_id, old_data, new_data, profiles(email)')
        .eq('company_id', company_id).in('entity_type', AUDIT[kind]).eq('entity_id', id)
        .order('created_at', { ascending: true }).limit(200), 'audit');
      const audit: AuditLogLine[] = auditRows.map((r) => ({
        id: String(r.id), created_at: String(r.created_at), user_id: str(r.user_id),
        user_email: (r.profiles as { email?: string } | null)?.email ?? str(r.user_id),
        action: String(r.action), entity_type: String(r.entity_type), entity_id: str(r.entity_id),
        old_values: (r.old_data ?? null) as Record<string, unknown> | null,
        new_values: (r.new_data ?? null) as Record<string, unknown> | null,
      }));

      const follow_ons: ActivityFollowOn[] = [];
      const docs = async (k: ActivityFollowOn['kind'], docType: string, table: string, numberCol: string,
                          amountCol: string | null, link: [string, string][]) => {
        let q = db.from(table).select(['id', numberCol, 'created_at', 'created_by', 'status',
          ...(amountCol ? [amountCol, 'currency'] : [])].join(', ')).eq('company_id', company_id);
        for (const [c, v] of link) q = q.eq(c, v);
        for (const r of await run(q.order('created_at', { ascending: true }).limit(100), table)) {
          follow_ons.push({ kind: k, doc_type: docType, doc_id: String(r.id), number: String(r[numberCol] ?? ''),
            at: String(r.created_at), user_id: str(r.created_by), amount: amountCol ? num(r[amountCol]) : null,
            currency: amountCol ? str(r.currency) : null, is_void: r.status === 'void' });
        }
      };
      // Payments applied to an invoice / bill: the allocation is the event.
      const applied = async (docType: 'invoice' | 'vendor_bill', payDocType: string) => {
        const allocs = await run(db.from('payment_allocations').select('payment_id, amount_applied, created_at')
          .eq('company_id', company_id).eq('doc_type', docType).eq('doc_id', id).limit(200), 'allocations');
        if (allocs.length === 0) return;
        const pays = await run(db.from('payments').select('id, payment_number, created_by, currency, status')
          .in('id', [...new Set(allocs.map((a) => String(a.payment_id)))]), 'payments');
        const byId = new Map(pays.map((p) => [String(p.id), p]));
        for (const a of allocs) {
          const p = byId.get(String(a.payment_id));
          if (!p) continue;
          follow_ons.push({ kind: 'payment', doc_type: payDocType, doc_id: String(p.id), number: String(p.payment_number ?? ''),
            at: String(a.created_at), user_id: str(p.created_by), amount: num(a.amount_applied),
            currency: str(p.currency), is_void: p.status === 'void' });
        }
      };

      switch (kind) {
        case 'sales_order':
          await docs('delivery_note', 'delivery_note', 'delivery_notes', 'delivery_number', null, [['sales_order_id', id]]);
          await docs('invoice', 'invoice', 'invoices', 'invoice_number', 'total_amount', [['source_order_id', id]]); break;
        case 'quote':
          await docs('sales_order', 'sales_order', 'sales_orders', 'order_number', 'total_amount', [['source_quote_id', id]]);
          await docs('invoice', 'invoice', 'invoices', 'invoice_number', 'total_amount', [['source_quote_id', id]]); break;
        case 'invoice':
          await applied('invoice', 'customer_payment');
          await docs('credit_note', 'credit_note', 'credit_notes', 'credit_note_number', 'total_amount', [['linked_invoice_id', id]]); break;
        case 'credit_note':
          await docs('refund', 'customer_payment', 'payments', 'payment_number', 'amount', [['source_doc_type', 'credit_note'], ['source_doc_id', id]]); break;
        case 'purchase_order':
          await docs('goods_receipt', 'goods_receipt', 'goods_receipts', 'grn_number', null, [['purchase_order_id', id]]); break;
        case 'goods_receipt':
          await docs('vendor_bill', 'vendor_bill', 'vendor_bills', 'bill_number', 'total_amount', [['linked_grn_id', id]]); break;
        case 'vendor_bill':
          await applied('vendor_bill', 'vendor_payment');
          await docs('debit_note', 'debit_note', 'debit_notes', 'debit_note_number', 'total_amount', [['linked_bill_id', id]]); break;
        case 'debit_note':
          await docs('refund', 'vendor_payment', 'payments', 'payment_number', 'amount', [['source_doc_type', 'debit_note'], ['source_doc_id', id]]); break;
        default: break;
      }

      return { created_at: str(head?.created_at), created_by: str(head?.created_by), audit, follow_ons };
    },

    async getReversalTrail(company_id, from, to): Promise<ReversalTrailLine[]> {
      const { data, error } = await client
        .from('journal_entries')
        .select('id, entry_number, date, source_type, total_debit, reversed_by_id, reversed_je:journal_entries!reversed_by_id(entry_number, date, profiles(email))')
        .eq('company_id', company_id)
        .not('reversed_by_id', 'is', null)
        .gte('date', from).lte('date', to)
        .order('date', { ascending: false });
      assertNoError(error, 'getReversalTrail');
      return (data ?? []).map(r => {
        const rev = r.reversed_je as unknown as { entry_number: string; date: string; profiles: { email: string } | null } | null;
        return {
          original_entry_number: r.entry_number,
          original_date: r.date as string,
          reversal_entry_number: rev?.entry_number ?? '',
          reversal_date: rev?.date ?? '',
          amount: Number(r.total_debit),
          source_type: r.source_type ?? '',
          reversed_by: rev?.profiles?.email ?? '',
        };
      });
    },
  };
}

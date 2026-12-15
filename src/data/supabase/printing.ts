/** Print templates and the payment details shown on documents. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_TEMPLATE_SETTINGS, normalizeSettings } from '@/modules/print/engine/types';
import type { DataAdapter } from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError } from './shared';

// ── Print Templates (Phase 15) ───────────────────────────────────────────
export function printTemplatesApi(ctx: AdapterContext): DataAdapter['printTemplates'] {
  const { client } = ctx;
  const db = client as unknown as SupabaseClient;
  type Row = import('../adapter').PrintTemplate;

  const map = (r: Record<string, unknown>): Row =>
    ({ ...r, settings: normalizeSettings(r.settings) }) as unknown as Row;

  const fallback = (company_id: string): Row => ({
    id: '', company_id, name: 'Default Template', template_style: 'classic',
    primary_color: '#0F172A', secondary_color: '#475569', accent_color: '#F5C242', text_color: '#0F172A',
    font_family: 'Inter', font_size: 'medium', logo_position: 'left', logo_size: 'medium',
    is_default: true, settings: DEFAULT_TEMPLATE_SETTINGS,
  });

  return {
    async list(company_id: string): Promise<Row[]> {
      const { data, error } = await db.from('print_templates')
        .select('*').eq('company_id', company_id)
        .order('is_default', { ascending: false }).order('created_at', { ascending: true });
      assertNoError(error, 'printTemplates.list');
      return (data ?? []).map(map);
    },

    async getResolved(company_id: string, documentType): Promise<Row> {
      // 1) per-doc-type default
      const { data: def } = await db.from('print_template_defaults')
        .select('template_id').eq('company_id', company_id).eq('document_type', documentType).maybeSingle();
      if (def?.template_id) {
        const { data: t } = await db.from('print_templates').select('*').eq('id', def.template_id).maybeSingle();
        if (t) return map(t);
      }
      // 2) company-wide default
      const { data: d } = await db.from('print_templates')
        .select('*').eq('company_id', company_id).eq('is_default', true).maybeSingle();
      if (d) return map(d);
      // 3) synthesized classic fallback (table empty / migration not yet run)
      return fallback(company_id);
    },

    async create(company_id: string, template): Promise<Row> {
      const insert = { ...template, company_id, settings: normalizeSettings(template.settings) };
      const { data, error } = await db.from('print_templates').insert(insert).select('*').single();
      assertNoError(error, 'printTemplates.create');
      return map(data);
    },

    async update(id: string, patch): Promise<Row> {
      const body = patch.settings ? { ...patch, settings: normalizeSettings(patch.settings) } : patch;
      const { data, error } = await db.from('print_templates').update(body).eq('id', id).select('*').single();
      assertNoError(error, 'printTemplates.update');
      return map(data);
    },

    async duplicate(id: string, newName: string): Promise<Row> {
      const { data: src, error: e1 } = await db.from('print_templates').select('*').eq('id', id).single();
      assertNoError(e1, 'printTemplates.duplicate.read');
      const rest = { ...(src as Record<string, unknown>) };
      for (const own of ['id', 'created_at', 'updated_at']) delete rest[own];
      const { data, error } = await db.from('print_templates')
        .insert({ ...rest, name: newName, is_default: false }).select('*').single();
      assertNoError(error, 'printTemplates.duplicate');
      return map(data);
    },

    async remove(id: string): Promise<void> {
      const { error } = await db.from('print_templates').delete().eq('id', id);
      assertNoError(error, 'printTemplates.remove');
    },

    async setDefault(company_id: string, id: string): Promise<void> {
      // Clear the existing default first (partial unique index allows only one).
      const { error: e1 } = await db.from('print_templates')
        .update({ is_default: false }).eq('company_id', company_id).eq('is_default', true);
      assertNoError(e1, 'printTemplates.setDefault.clear');
      const { error: e2 } = await db.from('print_templates').update({ is_default: true }).eq('id', id);
      assertNoError(e2, 'printTemplates.setDefault.set');
    },

    async setDocTypeDefault(company_id: string, documentType, id: string): Promise<void> {
      const { error } = await db.from('print_template_defaults')
        .upsert({ company_id, document_type: documentType, template_id: id }, { onConflict: 'company_id,document_type' });
      assertNoError(error, 'printTemplates.setDocTypeDefault');
    },

    async listDocTypeDefaults(company_id: string): Promise<Record<string, string>> {
      const { data, error } = await db.from('print_template_defaults')
        .select('document_type, template_id').eq('company_id', company_id);
      assertNoError(error, 'printTemplates.listDocTypeDefaults');
      const out: Record<string, string> = {};
      for (const r of (data ?? []) as { document_type: string; template_id: string }[]) {
        out[r.document_type] = r.template_id;
      }
      return out;
    },

    async clearDocTypeDefault(company_id: string, documentType): Promise<void> {
      const { error } = await db.from('print_template_defaults')
        .delete().eq('company_id', company_id).eq('document_type', documentType);
      assertNoError(error, 'printTemplates.clearDocTypeDefault');
    },

    async uploadLetterhead(company_id: string, file: File): Promise<string> {
      // Same public `logos` bucket and company-prefixed path as the logo;
      // a fresh name per upload so a replaced letterhead is never served stale.
      const ext = (file.name.split('.').pop() ?? 'png').toLowerCase();
      const path = `${company_id}/letterheads/${Date.now()}.${ext}`;
      const { error } = await client.storage.from('logos').upload(path, file, { upsert: false, contentType: file.type });
      if (error) throw new SupabaseDataError(`printTemplates.uploadLetterhead: ${error.message}`);
      return client.storage.from('logos').getPublicUrl(path).data.publicUrl;
    },
  };
}

// ── Document payment trace ───────────────────────────────────────────────
// What actually settled a document, read from the settling records
// themselves (allocations, refunds, bank/cash GL lines) — never from a
// status flag. Plain client reads, so RLS keeps every row in the caller's
// own company; nothing here writes.
export function documentPaymentsApi(ctx: AdapterContext): DataAdapter['documentPayments'] {
  const { client } = ctx;
  return {
    async list(doc_type, doc_id) {
      const db = client as unknown as SupabaseClient;
      type Embedded = {
        id: string; payment_number: string | null; date: string; status: string; amount: number;
        reference: string | null; currency: string | null;
        bank_accounts: { name: string; account_type: string | null; account_number: string | null } | null;
        payment_methods: { name: string } | null;
        contacts: { name: string } | null;
      };
      const PAY = 'id, payment_number, date, status, amount, reference, currency, '
        + 'bank_accounts(name, account_type, account_number), payment_methods(name), contacts(name)';
      const fromPayment = (kind: 'payment' | 'refund', p: Embedded, amount: number, discount: number) => ({
        kind, id: p.id, number: p.payment_number, date: p.date, status: p.status,
        amount, discount, currency: p.currency,
        account_name: p.bank_accounts?.name ?? null,
        account_type: p.bank_accounts?.account_type ?? null,
        account_number: p.bank_accounts?.account_number ?? null,
        method: p.payment_methods?.name ?? null,
        reference: p.reference || null,
        counterparty: p.contacts?.name ?? null,
      });

      const out: import('../adapter').DocumentPaymentLine[] = [];

      // 1. Receipts / vendor payments allocated to the document.
      if (doc_type === 'invoice' || doc_type === 'vendor_bill' || doc_type === 'credit_note' || doc_type === 'debit_note') {
        const { data, error } = await db.from('payment_allocations')
          .select(`amount_applied, discount_amount, payments(${PAY})`)
          .eq('doc_type', doc_type).eq('doc_id', doc_id);
        assertNoError(error, 'documentPayments.list allocations');
        for (const r of (data ?? []) as unknown as { amount_applied: number; discount_amount: number | null; payments: Embedded | null }[]) {
          if (r.payments) out.push(fromPayment('payment', r.payments, Number(r.amount_applied), Number(r.discount_amount ?? 0)));
        }
      }

      // 2. Refunds raised against the document (credit / debit notes).
      if (doc_type === 'credit_note' || doc_type === 'debit_note') {
        const { data, error } = await db.from('payments').select(PAY)
          .eq('source_doc_type', doc_type).eq('source_doc_id', doc_id);
        assertNoError(error, 'documentPayments.list refunds');
        for (const p of (data ?? []) as unknown as Embedded[]) out.push(fromPayment('refund', p, Number(p.amount), 0));
      }

      // 3. Expenses are paid when posted: the bank / cash GL line is the proof.
      if (doc_type === 'expense') {
        const { data: banks, error: bErr } = await db.from('bank_accounts')
          .select('coa_account_id, name, account_type, account_number');
        assertNoError(bErr, 'documentPayments.list bank accounts');
        const byCoa = new Map(((banks ?? []) as { coa_account_id: string | null; name: string; account_type: string | null; account_number: string | null }[])
          .filter(b => b.coa_account_id).map(b => [b.coa_account_id as string, b]));
        if (byCoa.size > 0) {
          const { data, error } = await db.from('general_ledger')
            .select('id, date, debit, credit, account_id, reversal_of_id, journal_entries(entry_number, reversed_by_id, reversal_of_id)')
            .eq('related_doc_type', 'expense').eq('related_doc_id', doc_id)
            .in('account_id', [...byCoa.keys()])
            .order('date').order('created_at');
          assertNoError(error, 'documentPayments.list ledger');
          for (const g of (data ?? []) as unknown as { id: string; date: string; debit: number; credit: number; account_id: string; reversal_of_id: string | null;
              journal_entries: { entry_number: string | null; reversed_by_id: string | null; reversal_of_id: string | null } | null }[]) {
            const b = byCoa.get(g.account_id)!;
            const je = g.journal_entries;
            out.push({
              kind: 'ledger', id: g.id, number: je?.entry_number ?? null, date: g.date,
              status: (je?.reversal_of_id || g.reversal_of_id) ? 'reversal' : je?.reversed_by_id ? 'reversed' : 'posted',
              amount: Number(g.credit) - Number(g.debit), discount: 0, currency: null,
              account_name: b.name, account_type: b.account_type, account_number: b.account_number,
              method: null, reference: null, counterparty: null,
            });
          }
        }
      }

      return out.sort((a, b) => a.date.localeCompare(b.date));
    },
  };
}

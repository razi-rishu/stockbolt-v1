/**
 * What a ledger line was actually about — read from its source document.
 *
 * A posted line's own description is written by the posting function and
 * only names the document ("Payment VP-1022", "Transfer in"), which the
 * Source column already says. Ledger-style screens (general ledger, customer
 * and supplier statements, bank reconciliation, journal entries) use this to
 * show who was paid or who paid, the reference and the note instead.
 *
 * Read-only and derived at read time: nothing is stored, so every past entry
 * improves too. One batched query per document type present, plus one for
 * the parties and one for account names. RLS keeps every read in the
 * caller's own company.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface DocRef { type: string; id: string }

export interface DocInfo {
  /** Document number, e.g. "VP-1022". */
  number: string | null;
  /** Customer / supplier, or for an expense with no supplier its expense account. */
  party: string | null;
  reference: string | null;
  /** Notes, description or the supplier's own bill number — free text. */
  note: string | null;
  /** Payments only: the documents it settled ("INV-1001, INV-1004"). */
  applied_to?: string | null;
  /** Bank transfers only: the two accounts. */
  from_account?: string | null;
  to_account?: string | null;
}

interface Source {
  table: string;
  number: string;
  /** Column holding the contact (customer / supplier). */
  party?: string;
  reference?: string;
  /** Free-text columns, first non-empty wins. */
  notes?: string[];
}

/** related_doc_type / source_type → where its details live. */
const SOURCES: Record<string, Source> = {
  invoice:              { table: 'invoices',              number: 'invoice_number',     party: 'contact_id',  reference: 'reference', notes: ['notes'] },
  vendor_bill:          { table: 'vendor_bills',          number: 'bill_number',        party: 'supplier_id', reference: 'supplier_bill_number', notes: ['notes', 'reference'] },
  payment:              { table: 'payments',              number: 'payment_number',     party: 'contact_id',  reference: 'reference', notes: ['notes'] },
  expense:              { table: 'expenses',              number: 'expense_number',     party: 'supplier_id', reference: 'reference', notes: ['description'] },
  goods_receipt:        { table: 'goods_receipts',        number: 'grn_number',         party: 'supplier_id', notes: ['notes'] },
  credit_note:          { table: 'credit_notes',          number: 'credit_note_number', party: 'contact_id',  notes: ['notes'] },
  debit_note:           { table: 'debit_notes',           number: 'debit_note_number',  party: 'supplier_id', notes: ['notes'] },
  sales_return:         { table: 'sales_returns',         number: 'return_number' },
  inventory_adjustment: { table: 'inventory_adjustments', number: 'adjustment_number',  notes: ['notes'] },
  stock_transfer:       { table: 'stock_transfers',       number: 'transfer_number' },
  bank_transfer:        { table: 'bank_transfers',        number: 'transfer_number',    reference: 'reference', notes: ['notes'] },
  pdc:                  { table: 'pdc_cheques',           number: 'pdc_number',         party: 'contact_id',  reference: 'cheque_number', notes: ['notes'] },
};

/** Document types a payment can be applied to → their number column. */
const APPLIED: Record<string, Source> = {
  invoice:     appliedSource('invoices', 'invoice_number'),
  vendor_bill: appliedSource('vendor_bills', 'bill_number'),
  credit_note: appliedSource('credit_notes', 'credit_note_number'),
  debit_note:  appliedSource('debit_notes', 'debit_note_number'),
};
function appliedSource(table: string, number: string): Source { return { table, number }; }

export const docKey = (type: string, id: string) => `${type}:${id}`;

const clean = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s ? s : null;
};

/**
 * Details for every document referenced, keyed by docKey(type, id). Types
 * with no known table are skipped. Never throws for a missing optional
 * table or column: a screen without details is better than a broken one.
 */
export async function loadDocInfo(client: SupabaseClient, refs: DocRef[]): Promise<Map<string, DocInfo>> {
  const out = new Map<string, DocInfo>();
  const idsByType: Record<string, Set<string>> = {};
  for (const r of refs) if (r.id && SOURCES[r.type]) (idsByType[r.type] ??= new Set()).add(r.id);

  const contactIds = new Set<string>();
  const bankIds = new Set<string>();
  const coaIds = new Set<string>();
  const raw: { type: string; row: Record<string, unknown> }[] = [];

  await Promise.all(Object.entries(idsByType).map(async ([type, ids]) => {
    const src = SOURCES[type];
    const cols = new Set(['id', src.number, src.party, src.reference, ...(src.notes ?? [])].filter(Boolean) as string[]);
    if (type === 'bank_transfer') { cols.add('from_account_id'); cols.add('to_account_id'); }
    if (type === 'expense') cols.add('expense_account_id');
    const { data, error } = await client.from(src.table).select([...cols].join(', ')).in('id', [...ids]);
    if (error) { console.warn(`loadDocInfo ${type}:`, error.message); return; }
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      raw.push({ type, row });
      if (src.party && typeof row[src.party] === 'string') contactIds.add(row[src.party] as string);
      if (type === 'bank_transfer') {
        if (typeof row.from_account_id === 'string') bankIds.add(row.from_account_id);
        if (typeof row.to_account_id === 'string') bankIds.add(row.to_account_id);
      }
      if (type === 'expense' && !row.supplier_id && typeof row.expense_account_id === 'string') coaIds.add(row.expense_account_id);
    }
  }));

  const names = async (table: string, ids: Set<string>): Promise<Map<string, string>> => {
    if (ids.size === 0) return new Map();
    const { data, error } = await client.from(table).select('id, name').in('id', [...ids]);
    if (error) { console.warn(`loadDocInfo ${table}:`, error.message); return new Map(); }
    return new Map(((data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  };
  const paymentIds = raw.filter((r) => r.type === 'payment').map((r) => r.row.id as string);
  const [contacts, banks, coa, applied] = await Promise.all([
    names('contacts', contactIds), names('bank_accounts', bankIds), names('chart_of_accounts', coaIds),
    appliedNumbers(client, paymentIds),
  ]);

  for (const { type, row } of raw) {
    const src = SOURCES[type];
    const partyId = src.party ? row[src.party] as string | null : null;
    const reference = src.reference ? clean(row[src.reference]) : null;
    const note = (src.notes ?? []).map((c) => clean(row[c])).find((v) => v && v !== reference) ?? null;
    out.set(docKey(type, row.id as string), {
      number: clean(row[src.number]),
      party: (partyId && contacts.get(partyId))
        || (type === 'expense' ? coa.get(row.expense_account_id as string) ?? null : null),
      reference,
      note,
      applied_to: type === 'payment' ? applied.get(row.id as string) ?? null : undefined,
      from_account: type === 'bank_transfer' ? banks.get(row.from_account_id as string) ?? null : undefined,
      to_account: type === 'bank_transfer' ? banks.get(row.to_account_id as string) ?? null : undefined,
    });
  }
  return out;
}

/** payment id → numbers of the documents it was applied to, at most three shown. */
async function appliedNumbers(client: SupabaseClient, paymentIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (paymentIds.length === 0) return out;
  const { data, error } = await client.from('payment_allocations')
    .select('payment_id, doc_type, doc_id').in('payment_id', paymentIds);
  if (error) { console.warn('loadDocInfo payment_allocations:', error.message); return out; }
  const allocs = (data ?? []) as { payment_id: string; doc_type: string; doc_id: string }[];
  const idsByType: Record<string, Set<string>> = {};
  for (const a of allocs) if (APPLIED[a.doc_type]) (idsByType[a.doc_type] ??= new Set()).add(a.doc_id);
  const numbers = new Map<string, string>();
  await Promise.all(Object.entries(idsByType).map(async ([type, ids]) => {
    const src = APPLIED[type];
    const { data: rows, error: e } = await client.from(src.table).select(`id, ${src.number}`).in('id', [...ids]);
    if (e) { console.warn(`loadDocInfo ${src.table}:`, e.message); return; }
    for (const r of (rows ?? []) as unknown as Record<string, string>[]) numbers.set(docKey(type, r.id), r[src.number]);
  }));
  const byPayment = new Map<string, string[]>();
  for (const a of allocs) {
    const n = numbers.get(docKey(a.doc_type, a.doc_id));
    if (!n) continue;
    const list = byPayment.get(a.payment_id) ?? [];
    if (!list.includes(n)) list.push(n);
    byPayment.set(a.payment_id, list);
  }
  for (const [id, list] of byPayment) {
    list.sort();
    out.set(id, list.length > 3 ? `${list.slice(0, 3).join(', ')} +${list.length - 3}` : list.join(', '));
  }
  return out;
}

/**
 * One readable line: "Al Noor Trading · INV-77 ref · Advance for Sayara".
 * For a bank transfer the party is the OTHER account: the money came from
 * it on a debit line and went to it on a credit line; 'both' (a whole
 * journal entry) names both accounts. Null when there is nothing beyond the
 * document number.
 */
export function docDetailsText(
  info: DocInfo | undefined,
  side: 'debit' | 'credit' | 'both',
  opts: { fallbackParty?: string | null; withParty?: boolean } = {},
): string | null {
  const withParty = opts.withParty ?? true;   // statements already name the party
  if (!info) return withParty ? clean(opts.fallbackParty) : null;
  const party = !withParty ? null : info.from_account !== undefined
    ? (side === 'both'
        ? [info.from_account, info.to_account].filter(Boolean).join(' → ') || null
        : side === 'debit' ? info.from_account : info.to_account)
    : info.party ?? clean(opts.fallbackParty);
  const parts: string[] = [];
  for (const p of [party, info.applied_to, info.reference, info.note]) {
    const v = clean(p);
    if (v && v !== info.number && !parts.includes(v)) parts.push(v.length > 120 ? `${v.slice(0, 117)}…` : v);
  }
  return parts.length ? parts.join(' · ') : null;
}

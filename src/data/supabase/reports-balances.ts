/** Who owes what: aging and statements. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { apAgingBucket } from '@/core/purchasing/purchase-calc';
import { moneyDp, moneyEpsilon, roundMoneyPlain } from '@/lib/money';
import { fetchAllPages } from '@/lib/paging';
import type {
  APAgingBucket as APAgingBucketType, APAgingReport, ARAgingBucket, ARAgingReport,
  CustomerStatement, CustomerStatementLine, DataAdapter, SupplierStatement, SupplierStatementLine,
} from '../adapter';
import { docDetailsText, docKey, loadDocInfo } from '../doc-details';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

export function balancesReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getControlAccountByContact' | 'getARAgingReport' | 'getCustomerStatement' | 'getMsmePayments' | 'getAPAgingReport' | 'getSupplierStatement'> {
  const { client, rest, tdsWithheldByBill, chequesOnAccount } = ctx;
  return {
    async getControlAccountByContact(
      company_id: string,
      account_code: string,
      as_of_date: string,
    ): Promise<import('../adapter').ControlAccountContactLine[]> {
      // Phase 12.24 — used by TB / BS drill-downs. Returns one row per
      // distinct contact_id (with a synthetic "(no contact)" row for
      // any null contact_ids) showing the cumulative debits, credits
      // and net balance from fiscal start through as_of_date.
      const { data, error } = await client
        .from('general_ledger')
        .select('contact_id, debit, credit, contacts(name)')
        .eq('company_id',   company_id)
        .eq('account_code', account_code)
        .lte('date',        as_of_date);
      assertNoError(error, 'reports.getControlAccountByContact');

      type Row = { contact_id: string | null; debit: number; credit: number; contacts: { name: string } | null };
      const byContact: Record<string, { name: string; debit: number; credit: number }> = {};
      for (const r of (data ?? []) as unknown as Row[]) {
        const key = r.contact_id ?? '__no_contact__';
        if (!byContact[key]) {
          byContact[key] = {
            name: r.contact_id ? (r.contacts?.name ?? r.contact_id) : '(no contact)',
            debit: 0, credit: 0,
          };
        }
        byContact[key].debit  += Number(r.debit  ?? 0);
        byContact[key].credit += Number(r.credit ?? 0);
      }

      return Object.entries(byContact)
        .map(([key, v]) => ({
          contact_id: key === '__no_contact__' ? null : key,
          contact_name: v.name,
          debit: v.debit,
          credit: v.credit,
          balance: v.debit - v.credit,
        }))
        // Drop rows that net to zero — they shouldn't clutter the drill-down.
        .filter(r => Math.abs(r.balance) > moneyEpsilon())
        // Largest absolute balance first.
        .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
    },

    async getARAgingReport(company_id, as_of_date): Promise<ARAgingReport> {
      // Paged: PostgREST stops at 1,000 rows without saying so.
      type InvRow = { id: string; invoice_number: string; contact_id: string; due_date: string | null; total_amount: number; contacts: { name: string } | null };
      const invs = await fetchAllPages<InvRow>('reports.getARAgingReport invoices', (f, t) => rest('invoices')
        .select('id, invoice_number, contact_id, due_date, total_amount, contacts(name)')
        .eq('company_id', company_id).eq('status', 'confirmed').lte('date', as_of_date)
        // phase225 — cash and card sales at the till were paid there (Doc 3 A2/A3).
        .not('sale_channel', 'in', '(pos_cash,pos_card)')
        .order('id').range(f, t), assertNoError);
      const allocs = await fetchAllPages<{ doc_id: string; amount_applied: number; discount_amount: number | null }>(
        'reports.getARAgingReport allocs', (f, t) => rest('payment_allocations')
          .select('doc_id, amount_applied, discount_amount')
          .eq('company_id', company_id).eq('doc_type', 'invoice').order('id').range(f, t), assertNoError);

      const allocByInv: Record<string, number> = {};
      for (const a of allocs ?? []) {
        allocByInv[a.doc_id] = (allocByInv[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
      }

      const asOf = new Date(as_of_date);
      const bucketMap: Record<string, ARAgingBucket> = {};
      // Paid above the invoice total (possible before phase178): the
      // customer's money on account, so it counts with their advances.
      const advanceByContact: Record<string, number> = {};

      for (const inv of invs ?? []) {
        const contact = inv.contacts as unknown as { name: string };
        const outstanding = Number(inv.total_amount) - (allocByInv[inv.id] ?? 0);
        if (outstanding < -moneyEpsilon()) advanceByContact[inv.contact_id] = (advanceByContact[inv.contact_id] ?? 0) - outstanding;
        if (outstanding <= 0) continue;

        const dueDate = inv.due_date ? new Date(inv.due_date) : asOf;
        const daysPast = Math.max(0, Math.floor((asOf.getTime() - dueDate.getTime()) / 86400000));

        if (!bucketMap[inv.contact_id]) {
          bucketMap[inv.contact_id] = {
            contact_id: inv.contact_id,
            contact_name: contact?.name ?? inv.contact_id,
            current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0, overdue: 0,
            // Phase 12.24 — populated after the loop from 2400 GL.
            // Phase 94 — credit_note_credit likewise, from credit_notes.
            advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
          };
        }
        const b = bucketMap[inv.contact_id];
        if (daysPast <= 30) b.current += outstanding;
        else if (daysPast <= 60) b.days_31_60 += outstanding;
        else if (daysPast <= 90) b.days_61_90 += outstanding;
        else b.over_90 += outstanding;
        b.total += outstanding;
        if (daysPast > 0) b.overdue += outstanding;
      }

      // Phase 12.24 — also pull the per-customer advance balance from
      // 2400, so the aging report shows the FULL position for each
      // customer (open invoices minus advance credit on file). A
      // customer with 1,000 outstanding and 200 advance owes 800 net.
      const advRows = await fetchAllPages<{ contact_id: string | null; debit: number; credit: number }>(
        'reports.getARAgingReport advances', (f, t) => rest('general_ledger')
          .select('contact_id, debit, credit').eq('company_id', company_id).eq('account_code', '2400')
          .lte('date', as_of_date).order('id').range(f, t), assertNoError);

      for (const r of advRows) {
        if (!r.contact_id) continue;
        // Liability account — credit > debit means customer credit.
        advanceByContact[r.contact_id] =
          (advanceByContact[r.contact_id] ?? 0) + (Number(r.credit ?? 0) - Number(r.debit ?? 0));
      }

      // Surface customers who have ONLY an advance (no open invoices)
      // so they don't disappear from the aging view.
      for (const [contactId, advance] of Object.entries(advanceByContact)) {
        if (Math.abs(advance) < moneyEpsilon()) continue;
        if (!bucketMap[contactId]) {
          // Look up name lazily from the invoices fetch (won't be there
          // for an advance-only customer); fall back to the contact_id.
          bucketMap[contactId] = {
            contact_id: contactId,
            contact_name: contactId, // backfill below if we have it from another query
            current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0, overdue: 0,
            advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
          };
        }
      }

      // Phase 94 — a confirmed credit note reduces what the customer owes,
      // but ONLY while it is still unsettled. The AR control account (1200)
      // already nets this out: the note credits 1200 and a cash refund
      // debits it straight back. This report derives from documents rather
      // than from the GL, so without this block it disagreed with its own
      // control account the moment a credit note existed — overstating the
      // customer by the note's value.
      const { data: cnRows, error: cnErr } = await client
        .from('credit_notes')
        .select('id, contact_id, total_amount')
        .eq('company_id', company_id)
        .eq('status', 'confirmed')
        .lte('date', as_of_date);
      assertNoError(cnErr, 'reports.getARAgingReport credit notes');

      const cnIds = (cnRows ?? []).map(r => r.id);
      // Settled two ways: refunded in cash (a payment that names the note
      // as its source document) or applied to another document.
      const refundByCn: Record<string, number> = {};
      const appliedByCn: Record<string, number> = {};
      if (cnIds.length) {
        const paymentsTbl = client.from('payments');
        const { data: refunds, error: refErr } = await paymentsTbl
          .select('source_doc_id, amount')
          .eq('company_id', company_id)
          .eq('source_doc_type', 'credit_note')
          .eq('status', 'confirmed')
          .lte('date', as_of_date)
          .in('source_doc_id', cnIds);
        assertNoError(refErr, 'reports.getARAgingReport credit-note refunds');
        for (const r of (refunds ?? []) as { source_doc_id: string | null; amount: number }[]) {
          if (!r.source_doc_id) continue;
          refundByCn[r.source_doc_id] = (refundByCn[r.source_doc_id] ?? 0) + Number(r.amount ?? 0);
        }

        const { data: cnAllocs, error: cnAllocErr } = await client
          .from('payment_allocations')
          .select('doc_id, amount_applied')
          .eq('company_id', company_id)
          .eq('doc_type', 'credit_note')
          .in('doc_id', cnIds);
        assertNoError(cnAllocErr, 'reports.getARAgingReport credit-note allocations');
        for (const r of cnAllocs ?? []) {
          appliedByCn[r.doc_id] = (appliedByCn[r.doc_id] ?? 0) + Number(r.amount_applied ?? 0);
        }
      }

      const creditNoteByContact: Record<string, number> = {};
      for (const cn of cnRows ?? []) {
        if (!cn.contact_id) continue;
        const outstanding =
          Number(cn.total_amount ?? 0) - (refundByCn[cn.id] ?? 0) - (appliedByCn[cn.id] ?? 0);
        if (outstanding <= moneyEpsilon()) continue;
        creditNoteByContact[cn.contact_id] =
          (creditNoteByContact[cn.contact_id] ?? 0) + outstanding;
      }

      // A customer whose only position is a credit note would otherwise be
      // missing from the report entirely, the same way an advance-only
      // customer was before Phase 12.24.
      for (const [contactId, credit] of Object.entries(creditNoteByContact)) {
        if (Math.abs(credit) < moneyEpsilon()) continue;
        if (!bucketMap[contactId]) {
          bucketMap[contactId] = {
            contact_id: contactId,
            contact_name: contactId, // backfilled below
            current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0, overdue: 0,
            advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
          };
        }
      }

      // phase213 (RPT-06) — cheques recorded on their own: paid on account.
      const chequeByContact = await chequesOnAccount(company_id, as_of_date, 'customer');
      for (const [contactId, chq] of Object.entries(chequeByContact)) {
        if (Math.abs(chq) < moneyEpsilon() || bucketMap[contactId]) continue;
        bucketMap[contactId] = {
          contact_id: contactId, contact_name: contactId, // backfilled below
          current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0, overdue: 0,
          advance_credit: 0, credit_note_credit: 0, cheque_credit: 0, net_due: 0,
        };
      }

      // Finish populating advance_credit + credit_note_credit + cheque_credit + net_due.
      for (const b of Object.values(bucketMap)) {
        const adv = advanceByContact[b.contact_id] ?? 0;
        const cnc = creditNoteByContact[b.contact_id] ?? 0;
        const chq = chequeByContact[b.contact_id] ?? 0;
        (b as ARAgingBucket).advance_credit     = +adv.toFixed(moneyDp());
        (b as ARAgingBucket).credit_note_credit = +cnc.toFixed(moneyDp());
        (b as ARAgingBucket).cheque_credit      = +chq.toFixed(moneyDp());
        (b as ARAgingBucket).net_due            = +(b.total - adv - cnc - chq).toFixed(moneyDp());
      }

      // For any new buckets created above without a contact_name, fetch
      // names in one extra round trip. Cheap; usually 0–1 contacts.
      const namelessIds = Object.values(bucketMap)
        .filter(b => b.contact_name === b.contact_id)
        .map(b => b.contact_id);
      if (namelessIds.length > 0) {
        const { data: nameRows } = await client
          .from('contacts').select('id, name').in('id', namelessIds);
        for (const r of (nameRows ?? []) as { id: string; name: string }[]) {
          if (bucketMap[r.id]) bucketMap[r.id].contact_name = r.name;
        }
      }

      const buckets = Object.values(bucketMap);
      return {
        as_of_date,
        buckets,
        total_current:  buckets.reduce((s, b) => s + b.current, 0),
        total_31_60:    buckets.reduce((s, b) => s + b.days_31_60, 0),
        total_61_90:    buckets.reduce((s, b) => s + b.days_61_90, 0),
        total_over_90:  buckets.reduce((s, b) => s + b.over_90, 0),
        grand_total:    buckets.reduce((s, b) => s + b.total, 0),
      };
    },

    async getCustomerStatement(company_id, contact_id, from, to): Promise<CustomerStatement> {
      const { data: contact, error: cErr } = await client.from('contacts').select('name')
        .eq('id', contact_id).single();
      assertNoError(cErr, 'reports.getCustomerStatement contact');

      // Phase 12.54 — query BOTH 1200 AR and 2400 Customer Advances so
      // overpayments show up on the statement. Previously the query
      // only hit 1200, which meant the AR-side of payments appeared
      // but the advance portion (cash the customer is sitting in
      // credit) didn't — closing balance overstated what they owe by
      // exactly the advance balance.
      //
      // Sign convention for the running balance (debit - credit) is
      // the same across both accounts because:
      //   1200 (AR, debit-balance): debit = customer owes more,
      //                              credit = paid
      //   2400 (Customer Advances, credit-balance): seen from the
      //                              customer's perspective, a credit
      //                              entry means they have credit
      //                              with us (we owe them), so it
      //                              reduces "amount customer owes
      //                              us". `debit - credit` produces
      //                              a NEGATIVE contribution from
      //                              advance-side credits, exactly
      //                              what we want.
      // RPT-01 — everything before `from` is the opening balance, so the
      // closing balance is what the customer really owes / is owed, not
      // just this period's movement. Both reads are paged: PostgREST stops at
      // 1,000 rows without saying so.
      const before = await fetchAllPages<{ debit: number; credit: number }>(
        'reports.getCustomerStatement opening',
        (f, t) => client.from('general_ledger').select('debit, credit')
          .eq('company_id', company_id).eq('contact_id', contact_id)
          .in('account_code', ['1200', '2400'])
          .lt('date', from).order('id').range(f, t),
        assertNoError,
      );
      const opening = roundMoneyPlain(before.reduce((sum, r) => sum + Number(r.debit) - Number(r.credit), 0));
      const glRows = await fetchAllPages(
        'reports.getCustomerStatement gl',
        (f, t) => client
          .from('general_ledger')
          .select('id, date, debit, credit, description, account_code, related_doc_type, related_doc_id, journal_entries(entry_number, source_type, reversed_by_id, reversal_of_id)')
          .eq('company_id', company_id)
          .eq('contact_id', contact_id)
          .in('account_code', ['1200', '2400'])
          .gte('date', from)
          .lte('date', to)
          .order('date')
          .order('created_at')
          .order('id')
          .range(f, t),
        assertNoError,
      );

      let balance = opening;
      // Reference and note of each source document (doc-details).
      const stmtDocs = await loadDocInfo(client as unknown as SupabaseClient, (glRows ?? [])
        .map(r => ({ type: r.related_doc_type ?? '', id: r.related_doc_id ?? '' })));
      const lines: CustomerStatementLine[] = (glRows ?? []).map(row => {
        const je = row.journal_entries as unknown as {
          entry_number: string;
          source_type: string | null;
          reversed_by_id: string | null;
          reversal_of_id: string | null;
        } | null;
        balance += Number(row.debit) - Number(row.credit);
        return {
          date: row.date as string,
          doc_type: row.related_doc_type ?? 'je',
          doc_number: je?.entry_number ?? row.id,
          document_number: row.related_doc_id
            ? stmtDocs.get(docKey(row.related_doc_type ?? '', row.related_doc_id))?.number ?? null
            : null,
          doc_id: row.related_doc_id ?? null,
          debit: Number(row.debit),
          credit: Number(row.credit),
          balance,
          source_type: je?.source_type ?? undefined,
          is_reversed: !!je?.reversed_by_id,
          is_reversal: !!je?.reversal_of_id,
          details: row.related_doc_id
            ? docDetailsText(stmtDocs.get(docKey(row.related_doc_type ?? '', row.related_doc_id)), Number(row.debit) > 0 ? 'debit' : 'credit', { withParty: false })
            : null,
          account_code: row.account_code as string | undefined,
        };
      });

      return {
        contact_id,
        contact_name: (contact as { name: string })?.name ?? contact_id,
        from_date: from,
        to_date: to,
        opening_balance: opening,
        lines,
        closing_balance: roundMoneyPlain(balance),
      };
    },

    async getMsmePayments(from, to, as_of) {
      // phase201 — worked out in the database (RLS: the caller's company only).
      const { data, error } = await client.rpc('msme_payment_report' as never, { p_from: from, p_to: to, p_as_of: as_of } as never);
      assertNoError(error, 'reports.getMsmePayments');
      return data as unknown as import('../adapter').MsmePaymentsReport;
    },

    async getAPAgingReport(company_id, as_of_date): Promise<APAgingReport> {
      // RPT-05 — aged per bill, like AR aging: each open bill (total less
      // payments, discounts and posted TDS) sits in the bucket of its own
      // due date. Supplier credits — advances (1400), open debit notes and
      // cheques issued on their own — are shown beside it and taken off in
      // net_due, so a supplier we are in credit with still appears.
      // Before, ledger lines were aged one by one: a new payment landed in
      // "current" against an old bill, and suppliers in credit were dropped.
      type BillRow = { id: string; supplier_id: string; date: string; due_date: string | null; total_amount: number; contacts: { name: string } | null };
      const bills = await fetchAllPages<BillRow>('reports.getAPAgingReport bills', (f, t) => rest('vendor_bills')
        .select('id, supplier_id, date, due_date, total_amount, contacts!vendor_bills_supplier_id_fkey(name)')
        .eq('company_id', company_id).eq('status', 'confirmed').lte('date', as_of_date)
        .order('id').range(f, t), assertNoError);
      const allocs = await fetchAllPages<{ doc_id: string; amount_applied: number; discount_amount: number | null }>(
        'reports.getAPAgingReport allocs', (f, t) => rest('payment_allocations')
          .select('doc_id, amount_applied, discount_amount')
          .eq('company_id', company_id).eq('doc_type', 'vendor_bill').order('id').range(f, t), assertNoError);
      const paid: Record<string, number> = {};
      for (const a of allocs) paid[a.doc_id] = (paid[a.doc_id] ?? 0) + Number(a.amount_applied) + Number(a.discount_amount ?? 0);
      const tds = await tdsWithheldByBill(company_id);

      type Acc = APAgingBucketType;
      const by: Record<string, Acc> = {};
      const bucketFor = (id: string, name: string | null | undefined): Acc => (by[id] ??= {
        contact_id: id, contact_name: name ?? id,
        current: 0, days_31_60: 0, days_61_90: 0, over_90: 0, total: 0, overdue: 0,
        advance_credit: 0, debit_note_credit: 0, cheque_credit: 0, net_due: 0,
      });
      for (const b of bills) {
        const open = Number(b.total_amount) - (paid[b.id] ?? 0) - (tds[b.id] ?? 0);
        // Paid above the bill (possible before phase178): our money with the
        // supplier, so it counts with the advances.
        if (open < -moneyEpsilon()) bucketFor(b.supplier_id, b.contacts?.name).advance_credit -= open;
        if (open <= moneyEpsilon()) continue;
        const acc = bucketFor(b.supplier_id, b.contacts?.name);
        const k = apAgingBucket(b.due_date ?? b.date, as_of_date);
        acc[k === 'current' ? 'current' : k === '31_60' ? 'days_31_60' : k === '61_90' ? 'days_61_90' : 'over_90'] += open;
        acc.total += open;
        if (b.due_date && b.due_date < as_of_date) acc.overdue += open;
      }

      // Debit notes still standing: less cash refunded and less applied.
      type DnRow = { id: string; supplier_id: string; total_amount: number; contacts: { name: string } | null };
      const dns = await fetchAllPages<DnRow>('reports.getAPAgingReport debit notes', (f, t) => rest('debit_notes')
        .select('id, supplier_id, total_amount, contacts!debit_notes_supplier_id_fkey(name)')
        .eq('company_id', company_id).eq('status', 'confirmed').lte('date', as_of_date)
        .order('id').range(f, t), assertNoError);
      if (dns.length) {
        const refunds = await fetchAllPages<{ source_doc_id: string | null; amount: number }>('reports.getAPAgingReport dn refunds', (f, t) => rest('payments')
          .select('source_doc_id, amount').eq('company_id', company_id).eq('source_doc_type', 'debit_note')
          .eq('status', 'confirmed').lte('date', as_of_date).order('id').range(f, t), assertNoError);
        const applied = await fetchAllPages<{ doc_id: string; amount_applied: number }>('reports.getAPAgingReport dn applied', (f, t) => rest('payment_allocations')
          .select('doc_id, amount_applied').eq('company_id', company_id).eq('doc_type', 'debit_note').order('id').range(f, t), assertNoError);
        const used: Record<string, number> = {};
        for (const r of refunds) if (r.source_doc_id) used[r.source_doc_id] = (used[r.source_doc_id] ?? 0) + Number(r.amount);
        for (const r of applied) used[r.doc_id] = (used[r.doc_id] ?? 0) + Number(r.amount_applied);
        for (const d of dns) {
          const open = Number(d.total_amount) - (used[d.id] ?? 0);
          if (open > moneyEpsilon()) bucketFor(d.supplier_id, d.contacts?.name).debit_note_credit += open;
        }
      }

      // Advances paid to suppliers (1400, debit balance = they owe us goods).
      const adv = await fetchAllPages<{ contact_id: string | null; debit: number; credit: number }>('reports.getAPAgingReport advances', (f, t) => rest('general_ledger')
        .select('contact_id, debit, credit').eq('company_id', company_id).eq('account_code', '1400')
        .lte('date', as_of_date).order('id').range(f, t), assertNoError);
      const advBy: Record<string, number> = {};
      for (const r of adv) if (r.contact_id) advBy[r.contact_id] = (advBy[r.contact_id] ?? 0) + Number(r.debit) - Number(r.credit);
      for (const [id, amt] of Object.entries(advBy)) if (Math.abs(amt) > moneyEpsilon()) bucketFor(id, null).advance_credit += amt;

      const chq = await chequesOnAccount(company_id, as_of_date, 'supplier');
      for (const [id, amt] of Object.entries(chq)) if (Math.abs(amt) > moneyEpsilon()) bucketFor(id, null).cheque_credit += amt;

      // Names for suppliers seen only through a credit.
      const nameless = Object.values(by).filter((b) => b.contact_name === b.contact_id).map((b) => b.contact_id);
      if (nameless.length) {
        const { data: names } = await client.from('contacts').select('id, name').in('id', nameless);
        for (const r of (names ?? []) as { id: string; name: string }[]) if (by[r.id]) by[r.id].contact_name = r.name;
      }

      const r = (n: number) => roundMoneyPlain(n);
      const buckets: APAgingBucketType[] = Object.values(by).map((b) => ({
        ...b,
        current: r(b.current), days_31_60: r(b.days_31_60), days_61_90: r(b.days_61_90), over_90: r(b.over_90), total: r(b.total), overdue: r(b.overdue),
        advance_credit: r(b.advance_credit), debit_note_credit: r(b.debit_note_credit), cheque_credit: r(b.cheque_credit),
        net_due: r(b.total - b.advance_credit - b.debit_note_credit - b.cheque_credit),
      })).filter((b) => Math.abs(b.total) > moneyEpsilon() || Math.abs(b.net_due) > moneyEpsilon())
        .sort((a, b) => b.total - a.total);

      return {
        as_of_date,
        buckets,
        total_current: r(buckets.reduce((s, b) => s + b.current, 0)),
        total_31_60:   r(buckets.reduce((s, b) => s + b.days_31_60, 0)),
        total_61_90:   r(buckets.reduce((s, b) => s + b.days_61_90, 0)),
        total_over_90: r(buckets.reduce((s, b) => s + b.over_90, 0)),
        grand_total:   r(buckets.reduce((s, b) => s + b.total, 0)),
      };
    },

    async getSupplierStatement(company_id, contact_id, from, to): Promise<SupplierStatement> {
      const { data: contact, error: cErr } = await client.from('contacts').select('name').eq('id', contact_id).single();
      assertNoError(cErr, 'reports.getSupplierStatement contact');

      // Phase 12.54 — query BOTH 2100 AP and 1400 Vendor Advances so
      // overpayments to the supplier (advances we still hold against
      // them) show up on the statement instead of leaving the closing
      // balance overstating what we owe. Sign convention `credit -
      // debit` works across both because:
      //   2100 (AP, credit-balance): credit = we owe more,
      //                              debit  = we paid
      //   1400 (Vendor Advances, asset): debit  = we prepaid (supplier
      //                              owes us → reduces "we owe
      //                              supplier"), credit = applied to
      //                              a bill (we owe more again).
      //                              `credit - debit` yields a
      //                              negative contribution from debit
      //                              entries on 1400, which is the
      //                              right effect.
      // RPT-01 — everything before `from` is the opening balance, so the
      // closing balance is what the supplier really owes / is owed, not
      // just this period's movement. Both reads are paged: PostgREST stops at
      // 1,000 rows without saying so.
      const before = await fetchAllPages<{ debit: number; credit: number }>(
        'reports.getSupplierStatement opening',
        (f, t) => client.from('general_ledger').select('debit, credit')
          .eq('company_id', company_id).eq('contact_id', contact_id)
          .in('account_code', ['2100', '2110', '2120', '1400'])
          .lt('date', from).order('id').range(f, t),
        assertNoError,
      );
      const opening = roundMoneyPlain(before.reduce((sum, r) => sum + Number(r.credit) - Number(r.debit), 0));
      const glRows = await fetchAllPages(
        'reports.getSupplierStatement gl',
        (f, t) => client
          .from('general_ledger')
          .select('id, date, debit, credit, description, account_code, related_doc_type, related_doc_id, journal_entries(entry_number, source_type, reversed_by_id, reversal_of_id)')
          .eq('company_id', company_id)
          .eq('contact_id', contact_id)
          .in('account_code', ['2100', '2110', '2120', '1400'])
          .gte('date', from)
          .lte('date', to)
          .order('date')
          .order('created_at')
          .order('id')
          .range(f, t),
        assertNoError,
      );

      let balance = opening;
      // Reference and note of each source document (doc-details).
      const stmtDocs = await loadDocInfo(client as unknown as SupabaseClient, (glRows ?? [])
        .map(r => ({ type: r.related_doc_type ?? '', id: r.related_doc_id ?? '' })));
      const lines: SupplierStatementLine[] = (glRows ?? []).map(row => {
        const je = row.journal_entries as unknown as {
          entry_number: string;
          source_type: string | null;
          reversed_by_id: string | null;
          reversal_of_id: string | null;
        } | null;
        balance += Number(row.credit) - Number(row.debit);
        return {
          date: row.date as string,
          doc_type: row.related_doc_type ?? 'je',
          doc_number: je?.entry_number ?? row.id,
          document_number: row.related_doc_id
            ? stmtDocs.get(docKey(row.related_doc_type ?? '', row.related_doc_id))?.number ?? null
            : null,
          doc_id: row.related_doc_id ?? null,
          debit: Number(row.debit),
          credit: Number(row.credit),
          balance,
          source_type: je?.source_type ?? undefined,
          is_reversed: !!je?.reversed_by_id,
          is_reversal: !!je?.reversal_of_id,
          details: row.related_doc_id
            ? docDetailsText(stmtDocs.get(docKey(row.related_doc_type ?? '', row.related_doc_id)), Number(row.debit) > 0 ? 'debit' : 'credit', { withParty: false })
            : null,
          account_code: row.account_code as string | undefined,
        };
      });

      return {
        contact_id, contact_name: (contact as { name: string })?.name ?? contact_id,
        from_date: from, to_date: to,
        opening_balance: opening, lines, closing_balance: roundMoneyPlain(balance),
      };
    },
  };
}

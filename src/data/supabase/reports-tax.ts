/** VAT and GST returns. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { moneyEpsilon } from '@/lib/money';
import { fetchAllPages } from '@/lib/paging';
import type { TaxReturn } from '@/lib/tax-return';
import { jurisdictionForCountry, netPayable, reconciliation as buildReconciliation, taxAccountsFor } from '@/lib/tax-return';
import type { TaxDoc, TaxDocLine, VatFacts } from '@/lib/vat-return-form';
import { allocateDoc, buildVatForm, sumFacts, vatFormCountry } from '@/lib/vat-return-form';
import type { Database } from '@/types/database';
import type { DataAdapter, VATReturn, VATReturnBox, VATReturnRegionRow } from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

/**
 * ACC-03 — the amounts before VAT on a return, split by supply type from the
 * confirmed documents of the period (standard / zero-rated / exempt / export),
 * the same way for every country. VAT itself stays the posted GL movement.
 * Before this, the UAE and India returns showed all of account 4100 as
 * standard-rated sales and cost of goods sold (5100) as purchases.
 * Also returns each customer's standard-rated sales, for the emirate split.
 */
async function loadVatFacts(
  client: SupabaseClient<Database>, company_id: string, from: string, to: string,
  output_tax: number, input_tax: number,
): Promise<{ facts: VatFacts; standardSalesByContact: Map<string, number> }> {
  interface Row {
    id?: string; contact_id?: string | null; total_amount: number | null; tax_amount: number | null; round_off_amount?: number | null;
    is_export?: boolean | null; is_opening?: boolean | null; linked_invoice_id?: string | null;
    invoice_items?: TaxDocLine[]; credit_note_items?: TaxDocLine[]; vendor_bill_items?: TaxDocLine[];
    debit_note_items?: TaxDocLine[]; expense_items?: TaxDocLine[];
  }
  const docs = (ctx: string, table: string, cols: string) => fetchAllPages<Row>(
    `vatFacts:${ctx}`,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- five tables, one shape; Row above types the result
    (f, t) => (client.from(table as any) as any)
      .select(cols).eq('company_id', company_id).eq('status', 'confirmed')
      .gte('date', from).lte('date', to).order('id').range(f, t),
    assertNoError,
  );
  const LINE = 'line_total, tax_amount, tax_rate, tax_category, products(tax_category, default_tax_treatment)';
  const [inv, cns, bills, dns, exps] = await Promise.all([
    docs('invoices', 'invoices', `contact_id, total_amount, tax_amount, round_off_amount, is_export, is_opening, invoice_items(${LINE}, tax_treatment)`),
    docs('credit_notes', 'credit_notes', `contact_id, total_amount, tax_amount, round_off_amount, linked_invoice_id, credit_note_items(${LINE})`),
    docs('vendor_bills', 'vendor_bills', `total_amount, tax_amount, round_off_amount, is_opening, vendor_bill_items(${LINE})`),
    docs('debit_notes', 'debit_notes', `total_amount, tax_amount, round_off_amount, debit_note_items(${LINE})`),
    docs('expenses', 'expenses', 'total_amount, tax_amount, expense_items(line_total, tax_amount)'),
  ]);
  // A credit note against an export invoice is an export correction.
  const linked = [...new Set(cns.map((c) => c.linked_invoice_id).filter(Boolean))] as string[];
  const exportInv = new Set<string>();
  for (let i = 0; i < linked.length; i += 200) {
    const { data, error } = await client.from('invoices').select('id, is_export').in('id', linked.slice(i, i + 200));
    assertNoError(error, 'vatFacts:linked');
    for (const r of (data ?? []) as unknown as { id: string; is_export: boolean | null }[]) if (r.is_export) exportInv.add(r.id);
  }
  const doc = (r: Row, sign: 1 | -1, lines: TaxDocLine[] | null | undefined, is_export = false): TaxDoc => ({
    sign, total_amount: r.total_amount, tax_amount: r.tax_amount, round_off_amount: r.round_off_amount ?? 0, is_export, lines: lines ?? [],
  });
  // Expenses: only lines that carry VAT are purchases on the return;
  // rent, salaries and other untaxed costs are not.
  const expenseDocs: TaxDoc[] = [];
  for (const e of exps) {
    const items = (e.expense_items ?? []).filter((l) => Number(l.tax_amount ?? 0) !== 0);
    if (items.length) {
      const total = items.reduce((s, l) => s + Number(l.line_total ?? 0), 0);
      const tax = items.reduce((s, l) => s + Number(l.tax_amount ?? 0), 0);
      expenseDocs.push({ sign: 1, total_amount: total, tax_amount: tax, lines: items });
    } else if (!(e.expense_items ?? []).length && Number(e.tax_amount ?? 0) !== 0) {
      expenseDocs.push({ sign: 1, total_amount: e.total_amount, tax_amount: e.tax_amount, lines: [] });
    }
  }
  // Opening balances are not supplies of the period (RPT-02).
  const salesRows: { row: Row; d: TaxDoc }[] = [
    ...inv.filter((r) => !r.is_opening).map((r) => ({ row: r, d: doc(r, 1, r.invoice_items, !!r.is_export) })),
    ...cns.map((r) => ({ row: r, d: doc(r, -1, r.credit_note_items, !!r.linked_invoice_id && exportInv.has(r.linked_invoice_id)) })),
  ];
  // A restocking fee kept on a credit note is a standard-rated supply: its
  // amount before VAT is what the fee posted to 4200 (credit_note_fee).
  const fees = await fetchAllPages<{ debit: number; credit: number; contact_id: string | null }>(
    'vatFacts:fees',
    (f, t) => client.from('general_ledger').select('debit, credit, contact_id, journal_entries!inner(source_type)')
      .eq('company_id', company_id).eq('account_code', '4200')
      .eq('journal_entries.source_type', 'credit_note_fee')
      .gte('date', from).lte('date', to).order('id').range(f, t) as never,
    assertNoError,
  );
  const feeDocs: { row: Row; d: TaxDoc }[] = fees.map((g) => {
    const base = Number(g.credit) - Number(g.debit);
    return { row: { contact_id: g.contact_id, total_amount: base, tax_amount: 0 }, d: { sign: 1, total_amount: base, tax_amount: 0, lines: [] } };
  });
  const allSales = [...salesRows, ...feeDocs];
  const facts = sumFacts(
    allSales.map((x) => x.d),
    [
      ...bills.filter((r) => !r.is_opening).map((r) => doc(r, 1, r.vendor_bill_items)),
      ...dns.map((r) => doc(r, -1, r.debit_note_items)),
      ...expenseDocs,
    ],
    output_tax, input_tax,
  );
  const standardSalesByContact = new Map<string, number>();
  for (const x of allSales) {
    const key = x.row.contact_id ?? '';
    standardSalesByContact.set(key, (standardSalesByContact.get(key) ?? 0) + allocateDoc(x.d).standard);
  }
  return { facts, standardSalesByContact };
}

export function taxReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getVATReturn' | 'getTaxReturn'> {
  const { client, rest } = ctx;
  return {
    async getVATReturn(company_id, from, to): Promise<VATReturn> {
      // Output VAT (account 2200) — credits = VAT collected on sales
      // A truncated VAT return is a wrong filing, not a wrong screen. Paged.
      type VatRow = { debit: number; credit: number; contact_id: string | null };
      const outRows = await fetchAllPages<VatRow>(
        'getVATReturn output',
        (f, t) => client
          .from('general_ledger')
          .select('debit, credit, contact_id')
          .eq('company_id', company_id)
          .eq('account_code', '2200')
          .gte('date', from).lte('date', to)
          .range(f, t),
        assertNoError,
      );

      const totalOutputVAT = (outRows ?? []).reduce((s, r) => s + Number(r.credit) - Number(r.debit), 0);

      // Input VAT (account 1500) — debits = VAT paid on purchases
      const inRows = await fetchAllPages<VatRow>(
        'getVATReturn input',
        (f, t) => client
          .from('general_ledger')
          .select('debit, credit, contact_id')
          .eq('company_id', company_id)
          .eq('account_code', '1500')
          .gte('date', from).lte('date', to)
          .range(f, t),
        assertNoError,
      );

      const totalInputVAT = (inRows ?? []).reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0);

      // ACC-03 — amounts before VAT by supply type, from the documents.
      const vat = await loadVatFacts(client as unknown as SupabaseClient<Database>, company_id, from, to, totalOutputVAT, totalInputVAT);
      const sales = vat.facts.sales, purchases = vat.facts.purchases;

      const outputBoxes: VATReturnBox[] = [
        { box: '1', label: 'Standard Rated Supplies', taxable_amount: Math.max(0, sales.standard), vat_amount: Math.max(0, totalOutputVAT) },
        // VAT201 box 4 holds zero-rated supplies, exports included.
        { box: '4', label: 'Zero Rated Supplies', taxable_amount: sales.zero_rated + sales.export, vat_amount: 0 },
        { box: '5', label: 'Exempt Supplies', taxable_amount: sales.exempt, vat_amount: 0 },
      ];
      const inputBoxes: VATReturnBox[] = [
        { box: '9', label: 'Standard Rated Expenses', taxable_amount: Math.max(0, purchases.standard), vat_amount: Math.max(0, totalInputVAT) },
      ];

      // ── Place-wise breakdown (VAT201 boxes 1a–1g) ─────────────────────
      // Group output taxable (4100) + output VAT (2200) by the CUSTOMER's
      // region, and input VAT (1500) by the SUPPLIER's region. Regions come
      // from the Phase 16 geography on contacts; AE emirates get their
      // official VAT201 box code. Contacts without a region → "Unassigned".
      const EMIRATE_BOX: Record<string, string> = {
        abudhabi: '1a', dubai: '1b', sharjah: '1c', ajman: '1d',
        ummalquwain: '1e', rasalkhaimah: '1f', fujairah: '1g',
      };
      const normName = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

      const { data: contactRows } = await client
        .from('contacts').select('id, region_id').eq('company_id', company_id);
      const regionOfContact: Record<string, string> = {};
      for (const c of (contactRows ?? []) as { id: string; region_id: string | null }[]) {
        if (c.region_id) regionOfContact[c.id] = c.region_id;
      }
      const { data: regionRows } = await client
        .from('geographic_regions').select('id, region_name');
      const regionName: Record<string, string> = {};
      for (const r of (regionRows ?? []) as { id: string; region_name: string }[]) {
        regionName[r.id] = r.region_name;
      }

      type RegionAcc = { taxable: number; vat: number };
      const groupBy = (rows: { contact_id?: string | null; debit: number; credit: number }[] | null, field: 'taxable' | 'vat', sign: 'credit' | 'debit', into: Map<string, RegionAcc>) => {
        for (const r of rows ?? []) {
          const key = (r.contact_id && regionOfContact[r.contact_id]) || '';
          const acc = into.get(key) ?? { taxable: 0, vat: 0 };
          const amt = sign === 'credit' ? Number(r.credit) - Number(r.debit) : Number(r.debit) - Number(r.credit);
          acc[field] += amt;
          into.set(key, acc);
        }
      };
      const outMap = new Map<string, RegionAcc>();
      for (const [contactId, amount] of vat.standardSalesByContact) {
        const key = (contactId && regionOfContact[contactId]) || '';
        const acc = outMap.get(key) ?? { taxable: 0, vat: 0 };
        acc.taxable += amount;
        outMap.set(key, acc);
      }
    groupBy(outRows as never, 'vat', 'credit', outMap);
      const inMap = new Map<string, RegionAcc>();
    groupBy(inRows as never, 'vat', 'debit', inMap);

      const toRegionRows = (map: Map<string, RegionAcc>): VATReturnRegionRow[] =>
        [...map.entries()]
          .filter(([, a]) => Math.abs(a.taxable) > moneyEpsilon() || Math.abs(a.vat) > moneyEpsilon())
          .map(([regionId, a]) => {
            const name = regionId ? (regionName[regionId] ?? 'Unassigned') : 'Unassigned';
            return { region_name: name, box: EMIRATE_BOX[normName(name)] ?? null, taxable_amount: a.taxable, vat_amount: a.vat };
          })
          .sort((a, b) => {
            if (a.region_name === 'Unassigned') return 1;
            if (b.region_name === 'Unassigned') return -1;
            if (a.box && b.box) return a.box.localeCompare(b.box);
            if (a.box) return -1;
            if (b.box) return 1;
            return a.region_name.localeCompare(b.region_name);
          });

      return {
        period_start: from, period_end: to,
        output_boxes: outputBoxes, total_output_vat: Math.max(0, totalOutputVAT),
        input_boxes: inputBoxes, total_input_vat: Math.max(0, totalInputVAT),
        net_vat_payable: Math.max(0, totalOutputVAT) - Math.max(0, totalInputVAT),
        untaxed_sales: sales.untaxed, untaxed_purchases: purchases.untaxed,
        output_by_region: toRegionRows(outMap),
        input_by_region: toRegionRows(inMap),
      };
    },

    async getTaxReturn(company_id, from, to): Promise<TaxReturn> {
      // Jurisdiction + its posted tax accounts (reuse the seedCOA/seedTaxRates
      // config). This recomputes NO tax — it only aggregates already-posted GL.
      const { data: company } = await client
        .from('companies').select('country_code').eq('id', company_id).maybeSingle();
      const jurisdiction = jurisdictionForCountry(company?.country_code);
      const accounts = taxAccountsFor(jurisdiction);

      // GL tax movement (posted-only by construction — GL holds confirmed docs,
      // voids net to zero). output = Σ(credit − debit) over output accounts;
      // input/ITC = Σ(debit − credit) over input accounts.
      const sumGL = async (codes: string[], side: 'output' | 'input'): Promise<number> => {
        const data = await fetchAllPages<{ debit: number; credit: number }>(
          'getTaxReturn:gl',
          (f, t) => client
            .from('general_ledger').select('debit, credit')
            .eq('company_id', company_id).in('account_code', codes)
            .gte('date', from).lte('date', to)
            .range(f, t),
          assertNoError,
        );
        return (data ?? []).reduce((s, r) => s + (side === 'output'
          ? Number(r.credit) - Number(r.debit)
          : Number(r.debit) - Number(r.credit)), 0);
      };
      const glOutput = await sumGL(accounts.output, 'output');
      const glInput  = await sumGL(accounts.input,  'input');
      // ACC-03 — amounts before VAT come from the documents, by supply type.
      const vat = await loadVatFacts(client as unknown as SupabaseClient<Database>, company_id, from, to, glOutput, glInput);
      const taxableSales    = vat.facts.sales.standard;
      const taxableExpenses = vat.facts.purchases.standard;

      // Reconciliation: GL tax vs tax carried on posted source documents.
      // Equal by construction unless a manual JE hit a tax account or a
      // document's posted tax ≠ its header. Reuses document tax; recomputes none.
      const sumDocTax = async (table: string, sign: 1 | -1): Promise<number> => {
        const data = await fetchAllPages<{ tax_amount: number | null }>(
          `getTaxReturn:${table}`,
          (f, t) => rest(table).select('tax_amount').eq('company_id', company_id).eq('status', 'confirmed')
            .gte('date', from).lte('date', to).order('id').range(f, t),
          assertNoError,
        );
        return data.reduce((s, r) => s + sign * Number(r.tax_amount ?? 0), 0);
      };
      const docOutput = (await sumDocTax('invoices', 1))      + (await sumDocTax('credit_notes', -1));
      const docInput  = (await sumDocTax('vendor_bills', 1))  + (await sumDocTax('debit_notes', -1))
        + (await sumDocTax('expenses', 1));

      const outLabel = jurisdiction === 'IN_GST' ? 'Output GST (taxable outward supplies)' : 'Output VAT (standard-rated supplies)';
      const inLabel  = jurisdiction === 'IN_GST' ? 'Input Tax Credit (ITC)' : 'Input VAT (standard-rated expenses)';

      // B4 — Saudi Arabia, Bahrain and Oman: the authority's own boxes. VAT
      // stays the GL figure above; only the amounts before VAT are split by
      // supply type from the confirmed documents. UAE and India are untouched.
      const formCountry = vatFormCountry((company as { country_code?: string | null } | null)?.country_code);
      let form: TaxReturn['form'] = null;
      if (formCountry) {
        form = { country: formCountry, lines: buildVatForm(formCountry, vat.facts) };
      }

      return {
        jurisdiction, period_start: from, period_end: to,
        output_tax: glOutput, input_tax: glInput,
        net_payable: netPayable(glOutput, glInput),
        output_boxes: [{ code: 'OUT', label: outLabel, taxable_amount: taxableSales,    tax_amount: glOutput }],
        input_boxes:  [{ code: 'IN',  label: inLabel,  taxable_amount: taxableExpenses, tax_amount: glInput  }],
        reconciliation: buildReconciliation(glOutput, docOutput, glInput, docInput),
        untaxed_sales: vat.facts.sales.untaxed, untaxed_purchases: vat.facts.purchases.untaxed,
        form,
      };
    },
  };
}

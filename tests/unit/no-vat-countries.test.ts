/**
 * No-VAT country fixes (country queue, 2026-12-10). Kuwait and Qatar have no
 * VAT, and e-invoicing is built only for the UAE and India, so other
 * countries must not see "Tax Invoice", "excl. VAT", the UAE VAT return or
 * the UAE e-invoice checklist. VAT countries keep exactly what they had.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { invoiceToDocumentData } from '@/modules/print/_signature/adapters';
import { getTaxLabels } from '@/lib/locale';

type Input = Parameters<typeof invoiceToDocumentData>[0];

function printTitle(country: string, tax: number): string | undefined {
  const input = {
    invoice: { id: 'i1', invoice_number: 'INV-1', date: '2026-12-10', due_date: null, status: 'confirmed', currency: 'KWD',
      subtotal: 10, tax_amount: tax, total_amount: 10 + tax, discount_amount: 0, notes: null, terms: null },
    items: [],
    contact: null,
    company: { id: 'c1', name: 'Test Co', country_code: country, is_tax_registered: true, tax_id: '100000000000003' },
  } as unknown as Input;
  return invoiceToDocumentData(input).title;
}

const read = (p: string) => readFileSync(p, 'utf8');

describe('no-VAT countries', () => {
  it('a Kuwait or Qatar invoice prints "Invoice"; one carrying tax keeps the usual title', () => {
    expect(printTitle('KW', 0)).toBe('Invoice');
    expect(printTitle('QA', 0)).toBe('Invoice');
    expect(printTitle('KW', 1)).toBeUndefined();   // template default: Tax Invoice
  });

  it('VAT countries are unchanged', () => {
    for (const c of ['AE', 'BH', 'OM', 'IN']) expect(printTitle(c, 0)).toBeUndefined();
    expect(printTitle('SA', 0)).toBe('Simplified Tax Invoice · فاتورة ضريبية مبسطة');
  });

  it('Bahrain and Oman print "VAT No.", the UAE keeps "TRN"', () => {
    expect(getTaxLabels('BH').registrationName).toBe('VAT No.');
    expect(getTaxLabels('OM').registrationName).toBe('VAT No.');
    expect(getTaxLabels('AE').registrationName).toBe('TRN');
    expect(getTaxLabels('IN').registrationName).toBe('GSTIN');
  });

  it('e-invoice UI only where it is built (UAE, India, and since Oman O5 Oman)', () => {
    const editor = read('src/modules/sales/invoice-editor.tsx');
    expect(editor).toContain("selectedCustomer && (companyCountry === 'AE' || companyCountry === 'IN' || companyCountry === 'OM')");
    // never the no-VAT countries
    expect(editor).not.toMatch(/companyCountry === '(KW|QA)'/);
    expect(read('src/modules/sales/einvoice-panel.tsx')).toContain('if (!jf.supported) return null;');
    expect(read('src/modules/contacts/contact-list.tsx')).toContain("{(companyCountry === 'AE' || companyCountry === 'IN') && <div>");
  });

  it('no VAT wording where there is no VAT', () => {
    expect(read('src/components/app-layout.tsx')).toContain("...(isUae ? [{ to: '/reports/vat-return'");
    expect(read('src/modules/dashboard/index.tsx')).toContain("vat ? t('dashboard.revenue_excl_tax', { tax: taxName }) : t('dashboard.revenue_no_tax')");
    expect(read('src/modules/reports/sales-by-salesperson.tsx')).toContain("vat ? 'reports.commission_note' : 'reports.commission_note_no_tax'");
    expect(read('src/modules/sales/invoice-editor.tsx')).toContain('{(showTax || header.is_export) && <div className="mt-3">');
    const en = JSON.parse(read('src/i18n/en.json'));
    const ar = JSON.parse(read('src/i18n/ar.json'));
    for (const [ns, k] of [['dashboard', 'revenue_no_tax'], ['dashboard', 'bills_no_tax'], ['reports', 'commission_note_no_tax']]) {
      expect(en[ns][k]).toBeTruthy();
      expect(ar[ns][k]).toBeTruthy();
      expect(en[ns][k]).not.toMatch(/VAT/);
    }
  });
});

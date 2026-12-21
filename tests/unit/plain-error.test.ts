/**
 * Every error the user reads says what is wrong and what to do, in the app's
 * own words (2026-12-21). The left side is what the database really sends.
 */
import { readFileSync, readdirSync } from 'node:fs';
import i18next from 'i18next';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';
import { SupabaseDataError, assertNoError } from '@/data/supabase/shared';
import { firstFormError } from '@/hooks/use-form-invalid-banner';
import { friendlyError } from '@/lib/error-message';
import { installFormMessages } from '@/lib/form-messages';
import { errorText, plainError, rawMessage } from '@/lib/plain-error';

beforeAll(async () => {
  await i18next.init({ lng: 'en', fallbackLng: 'en', resources: { en: { translation: en }, ar: { translation: ar } }, interpolation: { escapeValue: false } });
  installFormMessages();
});
beforeEach(() => i18next.changeLanguage('en'));

const ID = '3f2b8c1e-1d2f-4a5b-8c9d-0123456789ab';
const say = (raw: string) => plainError(raw).text;

describe('database errors in plain words', () => {
  it.each([
    ['invoices.confirm: confirm_invoice: date 2026-01-05 on or before period lock 2026-01-31', /^2026-01-05 is in a locked period: the books are locked up to 2026-01-31\. .*Settings → Period lock/],
    ['x.y: Period is locked up to 2026-01-31. Payroll cannot post on 2026-01-15. Unlock the period (Accounting → Period Lock) first.', /^2026-01-15 is in a locked period: the books are locked up to 2026-01-31/],
    ['confirm_invoice: account 1200 not found', /^Account 1200 is missing.*Settings → Chart of accounts/],
    [`confirm_payment: bank account ${ID} has no GL account`, /Banking → Bank accounts/],
    [`void_payment: payment ${ID} is bank-reconciled. Un-reconcile it first, then void.`, /^This payment is already matched in a bank reconciliation/],
    [`apply_advance: amount 500.00 exceeds available balance 300.00 on payment ${ID}`, /^You entered 500.00, but only 300.00 is available/],
    [`apply_advance: amount 500 is more than invoice ${ID} still owes`, /^You entered 500, which is more than is still owed on this invoice/],
    [`confirm_vendor_bill: bill ${ID} not in draft (status=confirmed)`, /^This bill is "Confirmed".*Only a draft/],
    [`payments.get: payment ${ID} not found`, /^We couldn't find this payment\./],
    ['invoices.save: null value in column "customer_id" of relation "invoices" violates not-null constraint', /^Customer is empty\. Fill it in/],
    ['invoices.save: new row violates row-level security policy for table "invoices"', /^Your role doesn't allow this.*Users and roles/],
    ['x: You do not have permission to do this (needs sales.write).', /^Your role doesn't allow this in Sales/],
    ['products.create: duplicate key value violates unique constraint "products_company_id_sku_key"', /^Another product already has this SKU/],
    ['invoices.create: duplicate key value violates unique constraint "invoices_company_id_invoice_number_key"', /^This document number is already used/],
    ['products.remove: update or delete on table "products" violates foreign key constraint "invoice_items_product_id_fkey" on table "invoice_items"', /^This product is used in other records/],
    ['x.y: invalid input syntax for type numeric: "abc"', /^"abc" is not a number/],
    ['x.y: TypeError: Failed to fetch', /^Couldn't reach StockBolt/],
    ['x.y: JWT expired', /^Your sign-in has ended/],
    ['x.y: Could not find the function public.foo(a, b) in the schema cache', /Refresh the page or update the app/],
    ['x.y: something_odd: bad jsonb_build_object at character 12', /^This didn't work, and we couldn't tell why/],
    ['Invalid login credentials', /^The email or password is wrong/],
  ])('%s', (raw, expected) => expect(say(raw)).toMatch(expected));

  it('keeps a sentence that already says what to do', () => {
    expect(say('x.y: Only draft invoices can be deleted. Void a confirmed invoice instead.')).toBe('Only draft invoices can be deleted. Void a confirmed invoice instead.');
    expect(say('act_on_leave: Please give a reason.')).toBe('Please give a reason.');
  });

  it('never shows ids, function names or column names', () => {
    for (const raw of [`a_b.c_d: confirm_x: row ${ID} oops`, 'void_opening_balance: no JE linked to doc 12', 'p_kind must be subsidiary | gl | bank, got z']) {
      expect(say(raw)).not.toMatch(/[a-z]_[a-z]|[0-9a-f]{8}-|\bJE\b/);
    }
  });

  it('answers in Arabic, and introduces a sentence that exists in English only', async () => {
    await i18next.changeLanguage('ar');
    expect(say('confirm_invoice: account 1200 not found')).toMatch(/^الحساب 1200/);
    expect(say('act_on_leave: Please give a reason.')).toMatch(/^تعذّر تنفيذ ذلك/);
  });
});

describe('the error every screen receives', () => {
  it('reads plainly and keeps the original for code and support', () => {
    let e: unknown;
    try { assertNoError({ message: 'null value in column "warehouse_id" violates not-null constraint' }, 'bills.save'); } catch (x) { e = x; }
    expect((e as Error).message).toMatch(/^Warehouse is empty/);
    expect(rawMessage(e)).toContain('warehouse_id');
    expect(friendlyError(e, true)).toMatchObject({ what: 'uiState.err_reason', detail: (e as Error).message });
    expect(friendlyError(new SupabaseDataError('x: Failed to fetch'), true).what).toBe('uiState.err_network');
  });
});

describe('no screen prints the error class or a code mistake', () => {
  it('errorText', () => {
    expect(errorText(new SupabaseDataError('x.y: account 1200 not found'))).toMatch(/^Account 1200/);
    expect(errorText(new Error('Enter an amount.'))).toBe('Enter an amount.');
    expect(errorText(new TypeError("Cannot read properties of undefined (reading 'id')"))).toMatch(/^This didn't work/);
    expect(errorText(new TypeError('Failed to fetch'))).toMatch(/^Couldn't reach StockBolt/);
  });
  it('no {String(error)} in a screen: it adds "SupabaseDataError:"', () => {
    const bad = (readdirSync('src', { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'))
      .filter((f) => /\{String\(\w*(?:\.?error)\)\}/i.test(readFileSync(`src/${f}`, 'utf8')));
    expect(bad).toEqual([]);
  });
});

describe('forms name the box to correct', () => {
  const schema = z.object({ bank_account_id: z.string().min(1), password: z.string().min(8), lines: z.array(z.object({ quantity: z.number().min(1) })) });
  const messages = (v: unknown) => Object.fromEntries(schema.safeParse(v).error!.issues.map((i) => [i.path.join('.'), i.message]));
  it('says it in plain words under the box', () => {
    const m = messages({ bank_account_id: '', password: 'abc', lines: [{ quantity: Number.NaN }] });
    expect(m).toEqual({ bank_account_id: 'Fill this in.', password: 'Enter at least 8 characters.', 'lines.0.quantity': 'Enter a number.' });
  });
  it('names the box and the line in the message at the top', () => {
    expect(firstFormError({ bank_account_id: { type: 'x', message: 'Fill this in.' } } as never)).toBe('Bank or cash account: Fill this in.');
    expect(firstFormError({ lines: [undefined, { quantity: { type: 'x', message: 'Enter a number.' } }] } as never)).toBe('Line 2 · Quantity: Enter a number.');
  });
});

it('every message exists in both languages with the same blanks', () => {
  const flat = (o: object, p = ''): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v] as [string, string]] : flat(v as object, `${p}${k}.`)));
  const a = Object.fromEntries(flat((ar as unknown as { plainErr: object }).plainErr));
  const blanks = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join();
  const e = flat((en as unknown as { plainErr: object }).plainErr);
  expect(Object.keys(a).sort()).toEqual(e.map(([k]) => k).sort());
  for (const [k, v] of e) expect(blanks(a[k]!), k).toBe(blanks(v));
});

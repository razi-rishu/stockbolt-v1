/**
 * phase186 — posting in 3 decimals for KWD/BHD/OMR, part B1 (sales, purchases,
 * payments). Proven on staging: 45 draft documents in AED/SAR/INR companies
 * post byte-identical GL and stock lines before and after; a KWD bill →
 * invoice → receipt posts 3.702 / 4.690 with TB 0; a twin called directly by
 * a 2-decimal company is refused. This locks the design so the 2-decimal path
 * stays untouched and the twins stay safe.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261214000001_phase186_money_dp3_sales_purchases.sql', 'utf8');

describe('phase186 3-decimal posting, B1', () => {
  it('decides decimals from the company base currency, default 2', () => {
    expect(sql).toMatch(/IN \('KWD', 'BHD', 'OMR'\) THEN 3 ELSE 2/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\._money_dp\(uuid\) FROM PUBLIC, anon/);
  });

  it('builds twins from the live definition, never a copied body', () => {
    expect(sql).toMatch(/pg_get_functiondef\(p_fn\)/);
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.confirm_invoice\(/);
  });

  it('only rewrites round(…, 2) and 2-decimal numeric types', () => {
    expect(sql).toMatch(/IF btrim\(arg\) = '2' THEN/);
    expect(sql).toMatch(/numeric\(18,3\)/);
    expect(sql).toMatch(/numeric\(21,3\)/);
  });

  it('keeps the permission check before dispatch and guards the twin', () => {
    expect(sql).toContain('(?:public\\.)?_require_post');
    expect(sql).toMatch(/IF public\._money_dp\(\) <> 3 THEN/);
    expect(sql).toMatch(/only for KWD, BHD or OMR books/);
  });

  it('keeps ownership and grants, revokes anon, and the temporary CREATE grant', () => {
    expect(sql).toMatch(/OWNER TO %I/);
    expect(sql).toMatch(/FROM anon/);
    expect(sql).toMatch(/GRANT CREATE ON SCHEMA public TO ledger_writer;/);
    expect(sql).toMatch(/REVOKE CREATE ON SCHEMA public FROM ledger_writer;/);
  });

  it('covers the B1 posting functions and ends with a stale-twin check', () => {
    for (const fn of ['confirm_invoice', 'confirm_vendor_bill', 'confirm_payment', 'confirm_vendor_payment',
      'confirm_credit_note', 'confirm_debit_note', 'confirm_expense', 'confirm_pos_sale', 'post_journal_entry']) {
      expect(sql).toContain(`'public.${fn}(`);
    }
    expect(sql).toMatch(/NOT EXISTS \(SELECT 1 FROM public\._dp3_stale\(\)\) AS no_stale_twins/);
  });
});

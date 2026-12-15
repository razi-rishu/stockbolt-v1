/**
 * phase177 — the System health receivables / payables checks must count a
 * receipt's post-sale discount (payment_allocations.discount_amount), the
 * same way the ledger and every app screen do. Without it a 295.70 invoice
 * settled by 295.00 cash + 0.70 discount shows 0.70 "still open" and B1 fails
 * on books that are correct (found live 2026-12-06).
 *
 * Static: reads the migration files, no database.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(__dirname, '..', '..', 'supabase', 'migrations');
const files = readdirSync(DIR).filter(f => f.endsWith('.sql')).sort();

/** The last migration that (re)defines or patches a function. */
function lastTouching(pattern: RegExp): { file: string; sql: string } {
  for (let i = files.length - 1; i >= 0; i--) {
    const sql = readFileSync(join(DIR, files[i]), 'utf8');
    if (pattern.test(sql)) return { file: files[i], sql };
  }
  throw new Error(`no migration matches ${pattern}`);
}

describe('phase177 — health checks count discounts', () => {
  it('the latest change to verify_invariants patches B1 and B2 to add discount_amount', () => {
    // The latest migration that patches the B1/B2 settled sub-query (phase213 touches other lines).
    const { file, sql } = lastTouching(/doc_id = b\\\.id AND pa\\\.doc_type = 'vendor_bill'/);
    expect(file).toMatch(/phase177|_phase1[7-9]\d|_phase[2-9]\d\d/);
    expect(sql).toMatch(/doc_id = i\\\.id AND pa\\\.doc_type = 'invoice'/);
    expect(sql).toMatch(/doc_id = b\\\.id AND pa\\\.doc_type = 'vendor_bill'/);
    expect(sql).toContain('SUM(pa.amount_applied + COALESCE(pa.discount_amount, 0))');
  });

  it('find_ar_mismatches counts discounts and nets settled credit notes, like B1', () => {
    const { sql } = lastTouching(/FUNCTION public\.find_ar_mismatches/);
    expect(sql).toContain('pa.amount_applied + COALESCE(pa.discount_amount, 0)');
    expect(sql).toMatch(/p\.source_doc_type = 'credit_note'/);
    expect(sql).toMatch(/SECURITY INVOKER/);
  });
});

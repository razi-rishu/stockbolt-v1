/**
 * phase178 — payment settlement guards.
 *
 * A. Editing a draft receipt kept only the cash part of each allocation, so a
 *    post-sale discount (phase 12.23) was silently lost and a discount-only
 *    row was refused. The RPC now stores discount_amount, and the adapter
 *    sends it.
 * B. apply_advance / apply_vendor_advance capped only at the advance's
 *    balance; they now refuse more than the invoice / bill still owes.
 *
 * Static: reads the migration and adapter files, no database.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const DIR = join(ROOT, 'supabase', 'migrations');
const files = readdirSync(DIR).filter(f => f.endsWith('.sql')).sort();
const p178 = files.find(f => f.includes('phase178'));
const sql = p178 ? readFileSync(join(DIR, p178), 'utf8') : '';

describe('phase178 — payment settlement guards', () => {
  it('the migration exists and patches all three functions in place', () => {
    expect(p178).toBeTruthy();
    expect(sql).toContain("pg_get_functiondef('public.update_payment_draft(uuid, jsonb, jsonb)'");
    expect(sql).toContain("pg_get_functiondef('public.apply_advance(uuid, uuid, numeric)'");
    expect(sql).toContain("pg_get_functiondef('public.apply_vendor_advance(uuid, uuid, numeric)'");
    // Refuses instead of guessing when the live text differs.
    expect(sql).toMatch(/IF n <> 1 THEN\s+RAISE EXCEPTION/);
  });

  it('A: the draft update stores the discount and refuses over-settlement', () => {
    expect(sql).toContain('(company_id, payment_id, doc_type, doc_id, amount_applied, discount_amount)');
    expect(sql).toContain("v_discount > 0 AND v_doc_type <> 'invoice'");
    expect(sql).toContain('v_amount + v_discount > v_doc_open + 0.005');
    // Bills count posted TDS, like the app's open-amount rule.
    expect(sql).toMatch(/tds_deductions t\s+WHERE t\.vendor_bill_id = b\.id AND t\.status = 'posted'/);
  });

  it('B: applying an advance is capped at what the document still owes', () => {
    expect(sql).toContain("apply_advance: amount % is more than invoice % still owes");
    expect(sql).toContain("apply_vendor_advance: amount % is more than bill % still owes");
  });

  it('the customer adapter sends discount_amount on a draft update', () => {
    const adapter = readFileSync(join(ROOT, 'src', 'data', 'supabaseAdapter.ts'), 'utf8');
    const start = adapter.indexOf("'payments.update'");
    const block = adapter.slice(Math.max(0, start - 1500), start);
    expect(block).toContain('update_payment_draft');
    expect(block).toMatch(/discount_amount:\s*a\.discount_amount \?\? 0/);
  });
});

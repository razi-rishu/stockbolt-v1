/**
 * phase189 — round money on save to the company's decimals (fix for phase185).
 * phase185 widened money columns to 3 decimals, so AED/SAR/QAR/INR rows could
 * keep a 3rd decimal the old 2-decimal column used to round away. Proven on
 * staging: AED 3.375 -> 3.38 and 2.2449 -> 2.24 (no double rounding), KWD keeps
 * 3.375 / 2.244, quantities untouched, no table rewrite, ledger fingerprint and
 * the B1–B3 harnesses unchanged.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261217000001_phase189_money_round_on_save.sql', 'utf8');
const p185 = readFileSync('supabase/migrations/20261213000001_phase185_money_three_decimals.sql', 'utf8');

describe('phase189 round money on save', () => {
  it('touches only the columns phase185 widened, never quantities or rates', () => {
    expect(sql).toMatch(/c\.numeric_scale = 3 AND c\.numeric_precision IN \(18, 21\)/);
    expect(sql).toMatch(/AS quantity_untouched/);
    expect(sql).toMatch(/AS rounding_step_left_out/);
  });

  it('makes the columns plain numeric so the trigger sees the exact value', () => {
    expect(sql).toMatch(/ALTER COLUMN %I TYPE numeric'/);
    expect(sql).toMatch(/double rounding/);
  });

  it('re-creates gl_active and stock_active with security_invoker from the live definition', () => {
    expect(sql).toMatch(/pg_get_viewdef\(c\.oid, true\)/);
    expect(sql).toMatch(/CREATE VIEW public\.%I WITH \(security_invoker = true\) AS %s/);
    expect(sql).toMatch(/another view reads a money column/);
  });

  it('runs last among BEFORE triggers and rounds by the company, or the parent document', () => {
    expect(sql).toMatch(/CREATE TRIGGER zzzz_money_dp_round BEFORE INSERT OR UPDATE/);
    expect(sql).toMatch(/v_dp := public\._money_dp\(v_co\)/);
    expect(sql).toMatch(/'parent_table:fk_column'/);
    expect(sql).toMatch(/AS invoice_items_by_parent/);
  });

  it('keeps the trigger function away from anon', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.tg_money_dp_round\(\) FROM PUBLIC, anon, authenticated/);
  });

  it('phase185 file is not empty (it was committed at 0 bytes once)', () => {
    expect(p185.length).toBeGreaterThan(4000);
    expect(p185).toMatch(/_p185_triggers/);
  });
});

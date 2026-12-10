/**
 * phase187 — posting in 3 decimals for KWD/BHD/OMR, part B2 (stock cost,
 * moving average, COGS). Proven on staging: 89 operations for 2-decimal
 * companies (B1 drafts, cloned adjustments and repacks, opening stock, a
 * stock recompute of every company) are identical before and after; a KWD
 * bill → sale posts COGS 2.468 at an average of 1.234 and stock = GL 1300.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261215000001_phase187_money_dp3_inventory.sql', 'utf8');

describe('phase187 3-decimal posting, B2', () => {
  it('leaves the live average trigger alone and adds a gated second one after it', () => {
    expect(sql).not.toMatch(/DROP TRIGGER IF EXISTS stock_ledger_recompute_valuation ON/);
    expect(sql).toMatch(/CREATE TRIGGER stock_ledger_recompute_valuation_dp3 AFTER INSERT ON public\.stock_ledger/);
    expect(sql).toMatch(/WHERE public\._money_dp\(company_id\) = 3/);
  });

  it('decides by the passed company where there is one', () => {
    expect(sql).toMatch(/'public\._money_dp\(p_company\) = 3'/);
    expect(sql).toMatch(/'p_company_id IS NOT NULL AND public\._money_dp\(p_company_id\) = 3'/);
  });

  it('reads the dispatch condition from one line (Postgres regex greediness)', () => {
    expect(sql).toContain('IF ([^\\n]*) THEN');
    expect(sql).not.toContain('IF (.*?) THEN');
  });

  it('hands OUT-parameter functions over with SELECT INTO', () => {
    expect(sql).toMatch(/SELECT \* INTO %s FROM %s; RETURN;/);
  });

  it('keeps the phase186 _dp3_rebuild signature and reports the trigger twin as stale', () => {
    expect(sql).toMatch(/FUNCTION public\._dp3_rebuild\(p_fn regprocedure\)/);
    expect(sql).toMatch(/stock trigger twin missing or out of date/);
  });

  it('covers the B2 functions and revokes the temporary CREATE grant', () => {
    for (const fn of ['confirm_inventory_adjustment', 'confirm_stock_repack', 'confirm_stock_transfer',
      'post_opening_stock', 'flush_stranded_deferred_cogs', 'repair_vendor_bill_je']) {
      expect(sql).toContain(`'public.${fn}(`);
    }
    expect(sql).toMatch(/REVOKE CREATE ON SCHEMA public FROM ledger_writer;/);
  });
});

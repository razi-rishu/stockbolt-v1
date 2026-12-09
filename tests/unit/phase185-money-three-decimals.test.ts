/**
 * phase185 — money columns widen to 3 decimals (queue item 1, stage A).
 * Proven on staging: GL sums and per-row values unchanged, re-run is a no-op,
 * gl_active still tenant-scoped, payroll confirm posts. This locks the
 * dangerous parts: the views keep security_invoker and their live grants,
 * and blocking triggers are re-created from their live definition.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261213000001_phase185_money_three_decimals.sql', 'utf8');

describe('phase185 three-decimal money', () => {
  it('re-creates gl_active and stock_active with security_invoker from the live definition', () => {
    expect(sql).toMatch(/pg_get_viewdef\(c\.oid, true\)/);
    expect(sql).toMatch(/CREATE VIEW public\.%I WITH \(security_invoker = true\) AS %s/);
    expect(sql).toMatch(/information_schema\.role_table_grants/);
    expect(sql).toMatch(/gl_active_invoker/);
  });

  it('only widens scale-2 money columns and leaves subscriptions and rates alone', () => {
    expect(sql).toMatch(/c\.numeric_scale = 2/);
    expect(sql).toMatch(/c\.numeric_precision IN \(15, 18\)/);
    expect(sql).toMatch(/NOT IN \('subscription_payments', 'subscription_plans', 'subscriptions'\)/);
    expect(sql).toMatch(/TYPE numeric\(%s,3\)/);
  });

  it('keeps blocking triggers by their live definition', () => {
    expect(sql).toMatch(/pg_get_triggerdef\(t\.oid\)/);
    expect(sql).toMatch(/EXECUTE t\.def;/);
  });

  it('runs in one transaction and rewrites each table once', () => {
    expect(sql.trimStart()).toMatch(/^--/);
    expect(sql).toMatch(/^BEGIN;$/m);
    expect(sql).toMatch(/^COMMIT;$/m);
    expect(sql).toMatch(/string_agg\(format\('ALTER COLUMN %I TYPE/);
  });
});

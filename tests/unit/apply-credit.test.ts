import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fillOldestFirst, planApply, planLines, type ApplyRowState } from '@/lib/apply-credit';

const docs = [
  { id: 'a', owed: 100 },
  { id: 'b', owed: 50 },
  { id: 'c', owed: 30 },
];
const full = (): ApplyRowState => ({ selected: true, mode: 'full', custom: '' });
const custom = (v: string): ApplyRowState => ({ selected: true, mode: 'custom', custom: v });

describe('apply credit plan (phase227)', () => {
  it('Full amount pays what is owed while credit lasts, oldest first', () => {
    const p = planApply(docs, { a: full(), b: full() }, 120);
    expect(p.rows.a).toEqual({ amount: 100, partial: false, problem: null });
    expect(p.rows.b).toEqual({ amount: 20, partial: true, problem: null });
    expect(p.total).toBe(120);
    expect(p.creditLeft).toBe(0);
    expect(p.canSave).toBe(true);
  });

  it('Custom amounts are counted before Full rows', () => {
    const p = planApply(docs, { a: full(), c: custom('30') }, 100);
    expect(p.rows.c!.amount).toBe(30);
    expect(p.rows.a!.amount).toBe(70);
    expect(p.rows.a!.partial).toBe(true);
  });

  it('a Full row with no credit left gets nothing and says so', () => {
    const p = planApply(docs, { a: full(), b: full() }, 100);
    expect(p.rows.b).toEqual({ amount: 0, partial: false, problem: 'no_credit_left' });
    expect(p.canSave).toBe(true);
  });

  it('refuses a custom amount above what the document owes', () => {
    const p = planApply(docs, { b: custom('60') }, 500);
    expect(p.rows.b!.problem).toBe('over_owed');
    expect(p.canSave).toBe(false);
  });

  it('refuses custom amounts that together exceed the credit', () => {
    const p = planApply(docs, { a: custom('90'), b: custom('40') }, 100);
    expect(p.overCredit).toBe(true);
    expect(p.canSave).toBe(false);
  });

  it('refuses an empty or zero custom amount', () => {
    expect(planApply(docs, { a: custom('') }, 100).rows.a!.problem).toBe('not_positive');
    expect(planApply(docs, { a: custom('0') }, 100).canSave).toBe(false);
  });

  it('nothing chosen means nothing to save', () => {
    expect(planApply(docs, {}, 100).canSave).toBe(false);
  });

  it('Fill oldest first chooses only what the credit can reach', () => {
    expect(Object.keys(fillOldestFirst(docs, 120))).toEqual(['a', 'b']);
    expect(Object.keys(fillOldestFirst(docs, 500))).toEqual(['a', 'b', 'c']);
    expect(fillOldestFirst(docs, 0)).toEqual({});
  });

  it('sends only rows with an amount, oldest first, each document once', () => {
    const p = planApply(docs, { c: custom('10'), a: full(), b: full() }, 110);
    expect(planLines(docs, p)).toEqual([{ doc_id: 'a', amount: 100 }, { doc_id: 'c', amount: 10 }]);
  });
});

describe('phase227 migration', () => {
  const sql = readFileSync('supabase/migrations/20270102000023_phase227_apply_credit_many.sql', 'utf8');
  it('patches all four apply functions in place and keeps them re-runnable', () => {
    for (const f of ['apply_vendor_advance(uuid, uuid, numeric)', 'apply_vendor_advance__dp3(uuid, uuid, numeric)',
                     'apply_advance(uuid, uuid, numeric)', 'apply_advance__dp3(uuid, uuid, numeric)']) {
      expect(sql).toContain(`'public.${f}'`);
    }
    expect(sql).toMatch(/already patched/);
  });
  it('supplier credit posts at today, checks the period lock, and every apply takes the credit lock', () => {
    expect(sql).toMatch(/v_bill\\\.date,\$re\$, 'CURRENT_DATE,', 3/);
    expect(sql).toMatch(/period_lock_date/);
    expect(sql.match(/pg_advisory_xact_lock\(hashtextextended\('sb_credit:'/g)!.length).toBeGreaterThanOrEqual(3);
  });
  it('never uses refunds as credit and is closed to anonymous callers', () => {
    expect(sql).toMatch(/source_doc_type IS NULL/);
    expect(sql).toMatch(/FROM PUBLIC, anon;/);
    expect(sql).toContain("record_migration('20270102000023'");
  });
});

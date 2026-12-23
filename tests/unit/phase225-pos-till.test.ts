/**
 * phase225 — the till (POS). Static: reads the migration and the app code; the
 * numbers are proven by scripts/staging-test-phase225.sql (AED and KWD).
 *  1. a sale writes its stock row whether or not the goods have a cost yet;
 *  2. a cash or card sale with no customer goes to the walk-in customer;
 *  3. cash and card till sales count as paid everywhere "owed" is worked out.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { plainError } from '@/lib/plain-error';

const sql = readFileSync('supabase/migrations/20270102000021_phase225_pos_till_fixes.sql', 'utf8');
const read = (p: string) => readFileSync(p, 'utf8');

function body(fn: string): string {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  expect(start, `${fn} is redefined`).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf('$function$;', start));
}

describe('phase225 till sale', () => {
  for (const fn of ['confirm_pos_sale', 'confirm_pos_sale__dp3']) {
    it(`${fn} writes the stock row before deciding whether there is a cost`, () => {
      const b = body(fn);
      const goods = b.indexOf("IF v_product_type IS DISTINCT FROM 'service' THEN");
      const row = b.indexOf('INSERT INTO public.stock_ledger', goods);
      const cost = b.indexOf('IF v_issue.has_cost THEN', goods);
      const queue = b.indexOf('INSERT INTO public.deferred_cogs_queue', goods);
      expect(goods).toBeGreaterThan(-1);
      expect(row, 'stock row inside the goods block').toBeGreaterThan(goods);
      expect(row, 'and before the cost decision').toBeLessThan(cost);
      expect(queue, 'the waiting cost is still queued when there is none').toBeGreaterThan(cost);
    });

    it(`${fn} uses the walk-in customer when none is picked, never for credit`, () => {
      const b = body(fn);
      expect(b).toMatch(/IF p_customer_id IS NULL THEN\s+SELECT id INTO p_customer_id FROM public\.contacts\s+WHERE company_id = v_company_id AND is_walk_in/);
      expect(b).toContain('ON CONFLICT (company_id) WHERE is_walk_in DO NOTHING');
      expect(b.indexOf('A sale on credit needs a named customer'))
        .toBeLessThan(b.indexOf('IF p_customer_id IS NULL THEN\n    SELECT id INTO p_customer_id'));
    });
  }

  it('adds one walk-in customer per company, additively', () => {
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS is_walk_in boolean NOT NULL DEFAULT false');
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS contacts_one_walk_in ON public.contacts (company_id) WHERE is_walk_in');
  });

  it('leaves cash and card till sales out of what is owed, in the database', () => {
    for (const fn of ['verify_invariants', 'find_ar_mismatches']) {
      expect(body(fn), fn).toContain("i.sale_channel NOT IN ('pos_cash', 'pos_card')");
    }
    expect(body('tg_payment_allocations_ceiling')).toMatch(/sale_channel IN \('pos_cash', 'pos_card'\)\) THEN\s+RAISE EXCEPTION 'settle: % was paid at the till/);
  });

  it('leaves them out in the app too', () => {
    const notTill = ".not('sale_channel', 'in', '(pos_cash,pos_card)')";
    expect(read('src/data/supabase/reports-balances.ts')).toContain(notTill);   // AR aging
    expect(read('src/data/supabase/reports-dashboard.ts')).toContain(notTill);  // overdue count
    const sales = read('src/data/supabase/sales.ts');
    expect(sales).toContain(notTill);                                           // open invoices per customer
    expect(sales).toContain(".in('sale_channel', ['pos_cash', 'pos_card'])");  // applied map: paid in full
    expect(read('src/modules/pos/pos-screen.tsx')).toContain("label: t('pos.walk_in_customer')");
  });

  it('stops, changing nothing, when a live function is not the version it was built from', () => {
    expect(sql).toMatch(/phase225 stopped: % differs from the expected version/);
    expect(sql.indexOf('DO $guard$')).toBeLessThan(sql.indexOf('CREATE OR REPLACE FUNCTION'));
    expect(sql).toContain("SELECT public.record_migration('20270102000021', 'phase225_pos_till_fixes');");
  });

  it('its refusals read as plain sentences', () => {
    expect(plainError("settle: INV-1016 was paid at the till. A payment can't be applied to it.").text)
      .toBe("INV-1016 was paid at the till. A payment can't be applied to it.");
    expect(plainError('confirm_pos_sale: A sale on credit needs a named customer. Choose the customer, not the walk-in customer.').text)
      .toBe('A sale on credit needs a named customer. Choose the customer, not the walk-in customer.');
  });
});

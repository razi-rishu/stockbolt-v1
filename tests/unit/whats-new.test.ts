/** The What's new list: every item translated, opens a real page, and shows only to people who can use it. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';
import { MODULE_KEYS } from '@/core/global-config';
import { WHATS_NEW_DATE, whatsNewInBell, whatsNewItems } from '@/lib/whats-new';

const modules = [...MODULE_KEYS];
const keys = (over: Partial<Parameters<typeof whatsNewItems>[0]>) =>
  whatsNewItems({ role: 'admin', permissions: [], modules, part_rules: true, ...over }).map((i) => i.key);

describe("what's new", () => {
  it('has text in both languages and a route for every item', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    for (const i of whatsNewItems({ role: 'admin', permissions: [], modules, part_rules: true })) {
      for (const lang of [en, ar]) {
        const text = lang.whatsNew as Record<string, string>;
        expect(text[i.key] && text[`${i.key}_text`], i.key).toBeTruthy();
      }
      const path = i.to.startsWith('/settings/') ? i.to.slice('/settings/'.length) : i.to;
      expect(app, i.to).toContain(`path="${path}"`);
    }
  });
  it('hides part rules from other companies and other modules from those without them', () => {
    expect(keys({})).toContain('part_rules');
    expect(keys({ part_rules: false })).not.toContain('part_rules');
    expect(keys({ role: null, permissions: ['sales.read'] })).toEqual(['apply_credit', 'clear_errors', 'part_search', 'list_search', 'dark_mode', 'new_look', 'sales_orders', 'email', 'two_step']);
    expect(keys({ modules: [] })).toContain('two_step');
  });
  it('leaves the bell after 45 days', () => {
    const day = 86400_000, from = new Date(WHATS_NEW_DATE).getTime();
    expect(whatsNewInBell(from + 44 * day)).toBe(true);
    expect(whatsNewInBell(from + 46 * day)).toBe(false);
  });
});

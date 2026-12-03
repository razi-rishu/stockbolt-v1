/**
 * Dark mode (2026-12-03): the no-flash script in index.html must agree with
 * src/lib/theme.ts about which pages stay light, and every colour token must
 * have a dark value, or a screen would go dark with one light patch in it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LIGHT_ONLY_EXACT, LIGHT_ONLY_PREFIXES, isLightOnlyPath } from '@/lib/theme';

const html = readFileSync('index.html', 'utf8');
const tokens = readFileSync('src/styles/theme-tokens.css', 'utf8');
const tailwind = readFileSync('tailwind.config.js', 'utf8');

const listIn = (name: string): string[] => {
  const m = new RegExp(`var ${name} = \\[([^\\]]*)\\]`).exec(html);
  if (!m) throw new Error(`index.html has no ${name} list`);
  return [...m[1].matchAll(/'([^']*)'/g)].map(x => x[1]);
};

const varsIn = (block: string): string[] => [...block.matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]);

describe('light-only pages', () => {
  it('index.html and src/lib/theme.ts list the same pages', () => {
    expect(listIn('exact')).toEqual(LIGHT_ONLY_EXACT);
    expect(listIn('prefixes')).toEqual(LIGHT_ONLY_PREFIXES);
  });

  it('keeps public and print pages light, app pages themed', () => {
    for (const p of ['/', '/login', '/register', '/contact', '/terms', '/invite/abc', '/print/invoice/1', '/print/payslips/9', '/setup'])
      expect(isLightOnlyPath(p), p).toBe(true);
    for (const p of ['/dashboard', '/contacts/customers', '/settings/print', '/sales/invoices/1', '/reports/trial-balance'])
      expect(isLightOnlyPath(p), p).toBe(false);
  });
});

describe('colour tokens', () => {
  const root = /:root \{([\s\S]*?)\n\}/.exec(tokens)![1];
  const dark = /html\.dark \{([\s\S]*?)\n {2}\}/.exec(tokens)![1];

  it('every light token has a dark value', () => {
    const darkVars = new Set(varsIn(dark));
    const missing = varsIn(root).filter(v => v !== '--color-scheme' && !darkVars.has(v));
    expect(missing).toEqual([]);
  });

  it('every Tailwind colour points at a defined token', () => {
    const defined = new Set(varsIn(root));
    const used = [...tailwind.matchAll(/var\((--c-[a-z0-9-]+)\)/g)].map(m => m[1]);
    expect(used.length).toBeGreaterThan(30);
    expect(used.filter(v => !defined.has(v))).toEqual([]);
  });

  it('dark colours apply on screen only, so printing stays light', () => {
    expect(tokens).toMatch(/@media screen \{\s*html\.dark \{/);
  });
});

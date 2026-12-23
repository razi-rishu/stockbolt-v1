/**
 * Dark mode (2026-12-03): the no-flash script in index.html must agree with
 * src/lib/theme.ts about which pages stay light, and every colour token must
 * have a dark value, or a screen would go dark with one light patch in it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_AUTH_PREFIXES, LIGHT_ONLY_EXACT, LIGHT_ONLY_PREFIXES, isLightOnlyPath, usesBlackLook } from '@/lib/theme';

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
    expect(listIn('appAuth')).toEqual(APP_AUTH_PREFIXES);
  });

  it('inside the app, sign-in pages follow the app look; the rest stays as on the web', () => {
    for (const p of ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/auth/callback'])
      expect(isLightOnlyPath(p, true), p).toBe(false);
    for (const p of ['/', '/terms', '/privacy', '/setup', '/print/invoice/1'])
      expect(isLightOnlyPath(p, true), p).toBe(true);
  });

  it('sign-in pages are black on the website and in the app; legal, setup and print keep teal', () => {
    for (const p of ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/auth/callback']) {
      expect(usesBlackLook(p), p).toBe(true);
      expect(usesBlackLook(p, true), p).toBe(true);
      expect(isLightOnlyPath(p), `${p} stays light on the website`).toBe(true);
    }
    for (const p of ['/terms', '/privacy', '/setup', '/print/invoice/1', '/invite/abc'])
      expect(usesBlackLook(p), p).toBe(false);
    expect(usesBlackLook('/dashboard')).toBe(true);
    // index.html's first-paint script makes the same choice.
    expect(html).toContain("if (!light || appAuth.some(function (x) { return p.indexOf(x) === 0; })) document.documentElement.classList.add('sb-mono');");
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

  it('the app palette covers every teal value and stays off paper and public pages', () => {
    const mono = /@media screen \{\s*html\.sb-mono:not\(\.dark\) \{([\s\S]*?)\n {2}\}/.exec(tokens)![1];
    const valuesIn = (block: string) => new Map([...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));
    const teal = /^(#(007A73|008F87|006A65|D7F4F1|EFFAF8|F6FAFC|0D1935|607185|E1E9ED|F0FBF9)|0 (122 115|106 101|84 80|64 61)|rgba\(0, 143, 135.*)$/i;
    const monoVars = valuesIn(mono);
    const left = [...valuesIn(root)].filter(([k, v]) => teal.test(v) && !monoVars.has(k)).map(([k]) => k);
    expect(left).toEqual([]);
    expect([...monoVars.values()].filter(v => teal.test(v))).toEqual([]);
  });

  it('dark colours apply on screen only, so printing stays light', () => {
    expect(tokens).toMatch(/@media screen \{\s*html\.dark \{/);
  });
});

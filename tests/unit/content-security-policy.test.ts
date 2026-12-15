/**
 * Plan 5.1 — the website's Content-Security-Policy is enforced, so anything it
 * does not name is blocked in the customer's browser. These catch the edits
 * that would break the live site without breaking a local run.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
const site = vercel.headers.find((h) => h.source === '/(.*)')!.headers;
const value = site.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
const policy = Object.fromEntries(value.split(';').map((d) => { const [name, ...rest] = d.trim().split(/\s+/); return [name, rest]; })) as Record<string, string[]>;

describe('Content-Security-Policy', () => {
  it('is enforced, not only reported', () => {
    expect(value).not.toBe('');
    expect(site.map((h) => h.key)).not.toContain('Content-Security-Policy-Report-Only');
  });

  it('allows exactly the inline scripts that are in index.html', () => {
    // Vercel builds from the repo's LF copy. Edit the theme script and this
    // fails: put the printed hash in vercel.json, or dark mode flashes white.
    const html = readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`);
    expect(inline.length).toBeGreaterThan(0);
    expect(policy['script-src']!.filter((s) => s.startsWith("'sha256-")).sort()).toEqual(inline.sort());
  });

  it('never allows inline or evaluated scripts, plug-ins, or being framed', () => {
    expect(policy['script-src']).not.toContain("'unsafe-inline'");
    expect(policy['script-src']).not.toContain("'unsafe-eval'");
    expect(policy['script-src']!.filter((s) => s.startsWith('http'))).toEqual(['https://*.razorpay.com']);
    expect(policy['object-src']).toEqual(["'none'"]);
    expect(policy['frame-ancestors']).toEqual(["'none'"]);
    expect(policy['base-uri']).toEqual(["'self'"]);
  });

  it('allows what the app needs: the database, payment window, fonts, pictures by link', () => {
    // Vite builds the smallest font files into the page as data: links.
    expect(policy['font-src']).toEqual(["'self'", 'data:']);
    expect(policy['connect-src']).toEqual(expect.arrayContaining(["'self'", 'https://*.supabase.co', 'https://*.razorpay.com']));
    expect(policy['frame-src']).toContain('https://*.razorpay.com');
    expect(policy['form-action']).toEqual(["'self'", 'https://api.razorpay.com']);
    // Categories and brands take any https picture link; QR codes are data:.
    expect(policy['img-src']).toEqual(expect.arrayContaining(["'self'", 'data:', 'blob:', 'https:']));
  });
});

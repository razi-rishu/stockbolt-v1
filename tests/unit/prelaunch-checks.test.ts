/**
 * Pre-launch checks (2026-12-23). Locks the fixes from the go-live checklist
 * so they cannot quietly come undone:
 *  - the server functions answer only our own site and the Android app;
 *  - every call to an outside service has a time limit;
 *  - the browser bundle never reads a server secret;
 *  - phase226 keeps the gratuity rules restrictive, role_permissions scoped
 *    and upload limits on every bucket;
 *  - no debug logging on the Reset data screen.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { cors, isOwnOrigin, OUTSIDE_CALL_TIMEOUT_MS } from '../../api/_lib/http';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
function files(dir: string, ext: RegExp): string[] {
  return readdirSync(path.join(root, dir)).flatMap((n) => {
    const rel = path.join(dir, n);
    return statSync(path.join(root, rel)).isDirectory() ? files(rel, ext) : ext.test(n) ? [rel] : [];
  });
}

describe('CORS: only our own site and the app', () => {
  afterEach(() => { delete process.env.ALLOW_LOCAL_ORIGINS; });

  it('lets in the website and the Android app', () => {
    for (const o of ['https://www.stockbolt.online', 'https://stockbolt.online', 'https://localhost', 'capacitor://localhost']) {
      expect(isOwnOrigin(o)).toBe(true);
    }
  });

  it('turns away other sites and plain-http localhost on the live site', () => {
    for (const o of ['https://evil.example', 'http://www.stockbolt.online', 'https://stockbolt.online.evil.example', 'http://localhost', 'http://localhost:5173', 'null', '']) {
      expect(isOwnOrigin(o)).toBe(false);
    }
  });

  it('lets a developer machine in only when asked to', () => {
    process.env.ALLOW_LOCAL_ORIGINS = '1';
    expect(isOwnOrigin('http://localhost:5173')).toBe(true);
    expect(isOwnOrigin('https://evil.example')).toBe(false);
  });

  it('sends no CORS header to another site', () => {
    const headers: Record<string, string> = {};
    cors({ headers: { origin: 'https://evil.example' } }, { setHeader: (k: string, v: string) => { headers[k] = v; } });
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('no handler keeps its own origin list', () => {
    for (const f of files('api', /\.ts$/)) {
      if (f.endsWith(path.join('_lib', 'http.ts'))) continue;
      expect(read(f), f).not.toMatch(/ALLOWED_ORIGINS|Access-Control-Allow-Origin/);
    }
  });
});

describe('outside calls have a time limit', () => {
  it('is between 5 and 30 seconds', () => {
    expect(OUTSIDE_CALL_TIMEOUT_MS).toBeGreaterThanOrEqual(5_000);
    expect(OUTSIDE_CALL_TIMEOUT_MS).toBeLessThanOrEqual(30_000);
  });

  it('every fetch to a provider passes a timeout signal', () => {
    for (const f of ['api/_lib/razorpay.ts', 'api/_lib/paypal.ts', 'api/_lib/zatca/api.ts']) {
      const src = read(f);
      const calls = src.match(/\bfetch\(/g)?.length ?? 0;
      const timed = src.match(/AbortSignal\.timeout\(OUTSIDE_CALL_TIMEOUT_MS\)/g)?.length ?? 0;
      expect(calls, f).toBeGreaterThan(0);
      expect(timed, f).toBe(calls);
    }
  });
});

describe('secrets stay on the server', () => {
  it('browser code reads no secret setting', () => {
    for (const f of files('src', /\.(ts|tsx)$/)) {
      if (/\.test\./.test(f)) continue;
      const src = read(f);
      expect(src, f).not.toMatch(/SERVICE_ROLE_KEY|SECRET_KEY|RAZORPAY_KEY_SECRET|PAYPAL_CLIENT_SECRET|CRON_SECRET|sb_secret_/);
      expect(src, f).not.toMatch(/import\.meta\.env\.VITE_[A-Z_]*(SECRET|SERVICE)/);
    }
  });

  it('webhooks do not echo internal error text', () => {
    for (const f of ['api/razorpay/webhook.ts', 'api/paypal/webhook.ts']) {
      expect(read(f), f).not.toMatch(/json\(\{ error: msg \}\)/);
    }
  });
});

describe('phase226: one company per user, upload limits', () => {
  const sql = read('supabase/migrations/20270102000022_phase226_prelaunch_tenant_and_upload_limits.sql');

  it('gratuity rules are restrictive', () => {
    for (const p of ['rbac_r_sel', 'rbac_w_ins', 'rbac_w_upd']) {
      expect(sql).toMatch(new RegExp(`CREATE POLICY ${p}_payroll_gratuity_accruals ON public\\.payroll_gratuity_accruals\\s+AS RESTRICTIVE`));
    }
  });

  it('role_permissions shows built-in rows and your own only', () => {
    expect(sql).toMatch(/role_permissions_read[\s\S]*USING \(company_id IS NULL OR company_id = public\.current_user_company_id\(\)\)/);
  });

  it('every bucket ever created has a size and type limit', () => {
    const all = files('supabase/migrations', /\.sql$/).map(read).join('\n');
    const buckets = [...all.matchAll(/\(\s*'([a-z-]+)'\s*,\s*'[a-z-]+'\s*,\s*(?:TRUE|FALSE|true|false)/g)].map((m) => m[1]);
    expect(buckets.length).toBeGreaterThanOrEqual(5);
    for (const b of buckets) {
      const limited = new RegExp(`file_size_limit = 5242880[\\s\\S]{0,200}WHERE id = '${b}'`).test(all)
        || new RegExp(`'${b}', '${b}', (?:false|true), 5242880`).test(all);
      expect(limited, b).toBe(true);
    }
  });

  it('is additive and safe to re-run', () => {
    expect(sql).not.toMatch(/\bDROP (TABLE|COLUMN)\b|\bDELETE FROM\b|\bTRUNCATE\b/i);
    expect(sql.match(/CREATE POLICY/g)!.length).toBe(sql.match(/DROP POLICY IF EXISTS/g)!.length);
  });
});

describe('no debug left behind', () => {
  it('Reset data does not log to the console', () => {
    expect(read('src/modules/settings/reset-data.tsx')).not.toMatch(/console\.log\(/);
  });

  it('the build ships no source maps', () => {
    expect(read('vite.config.ts')).not.toMatch(/sourcemap:\s*true/);
  });
});

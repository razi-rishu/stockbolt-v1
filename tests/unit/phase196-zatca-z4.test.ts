/**
 * phase196 (ZATCA Z4) — sending confirmed invoices and credit notes. Static
 * checks on the migration; the staging run against ZATCA's sandbox (reported,
 * cleared, credit note, refused edit and cancel, the hash chain) is recorded
 * in docs/country-compliance-audit-2026-12.md.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const SQL = readFileSync('supabase/migrations/20261224000001_phase196_zatca_z4_send.sql', 'utf8');
const fn = (name: string) => {
  const i = SQL.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(i, name).toBeGreaterThan(-1);
  return SQL.slice(i, SQL.indexOf('$$;', SQL.indexOf('$$', i) + 2));
};
const grants = (sig: string) => {
  const esc = sig.replace(/[()]/g, '\\$&');
  const revoke = new RegExp(`REVOKE ALL ON FUNCTION public\\.${esc}\\s+FROM ([^;]+);`).exec(SQL)?.[1] ?? '';
  const grant = new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${esc}\\s+TO ([^;]+);`).exec(SQL)?.[1] ?? '';
  return { revoke, grant };
};

describe('phase196 ZATCA sending', () => {
  it('only the server records documents and ZATCA answers, and runs the retry queue', () => {
    for (const sig of ['zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text, text)',
                       'zatca_record_result(uuid, text, text, text, text, text, jsonb)', 'zatca_retry_queue(int)']) {
      const g = grants(sig);
      expect(g.revoke, sig).toMatch(/PUBLIC, anon, authenticated/);
      expect(g.grant, sig).toBe('service_role');
    }
    // the old nine-argument version is dropped, not left callable
    expect(SQL).toContain('DROP FUNCTION IF EXISTS public.zatca_record_document(uuid, uuid, uuid, text, bigint, text, text, uuid, text);');
  });

  it('users may queue and list, with sales rights; the retry choice needs settings rights', () => {
    expect(grants('zatca_queue_document(uuid, uuid)').grant).toMatch(/authenticated/);
    expect(grants('zatca_queue_document(uuid, uuid)').revoke).not.toMatch(/authenticated/);
    expect(fn('zatca_queue_document')).toContain("auth_require('sales.write')");
    expect(fn('zatca_pending_documents')).toContain("auth_require('sales.read')");
    expect(fn('zatca_set_auto_retry')).toContain("auth_require('settings.write')");
    expect(SQL).toMatch(/GRANT SELECT \(auto_retry\) ON public\.zatca_devices TO authenticated;/);
  });

  it('queueing refuses what must not reach ZATCA', () => {
    const q = fn('zatca_queue_document');
    for (const code of ['bad_document', 'not_connected', 'not_confirmed', 'before_connection', 'other_einvoice']) {
      expect(q).toContain(`'zatca:${code}'`);
    }
  });

  it('is additive and safe to run twice', () => {
    expect(SQL).toMatch(/ADD COLUMN IF NOT EXISTS auto_retry boolean NOT NULL DEFAULT true/);
    expect(SQL).toMatch(/ADD COLUMN IF NOT EXISTS zatca_cleared_xml text/);
    expect(SQL).toMatch(/ADD COLUMN IF NOT EXISTS zatca_result jsonb/);
    expect(SQL).not.toMatch(/DROP TABLE|DROP COLUMN|ALTER COLUMN .* TYPE/i);
    // the cancel patch is built from the live definition and skips itself on a re-run
    expect(SQL).toContain("pg_get_functiondef('public.cancel_einvoice_document(uuid, text)'::regprocedure)");
    expect(SQL).toMatch(/A ZATCA e-invoice cannot be cancelled' IN v_def\) > 0 THEN\s+RETURN;/);
  });
});

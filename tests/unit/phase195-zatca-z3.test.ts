/**
 * phase195 (ZATCA Z3) — onboarding storage. Static checks on the migration;
 * the staging run (sandbox onboarding through the screen, Vault rows,
 * column grants) is recorded in docs/country-compliance-audit-2026-12.md.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const SQL = readFileSync('supabase/migrations/20261223000001_phase195_zatca_z3_onboarding.sql', 'utf8');
const fn = (name: string) => {
  const i = SQL.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(i, name).toBeGreaterThan(-1);
  return SQL.slice(i, SQL.indexOf('END $$;', i));
};

describe('phase195 ZATCA onboarding', () => {
  it('keeps the key and ZATCA credentials in Vault, and hides their ids from users', () => {
    expect(fn('zatca_finish_onboarding')).toMatch(/vault\.create_secret\(p_private_key/);
    expect(fn('zatca_finish_onboarding')).toMatch(/vault\.create_secret\(v_creds/);
    expect(SQL).toMatch(/REVOKE ALL ON public\.zatca_devices FROM anon, authenticated;/);
    const grant = /GRANT SELECT \(([^)]+)\)\s+ON public\.zatca_devices TO authenticated;/.exec(SQL);
    expect(grant).not.toBeNull();
    expect(grant![1]).not.toMatch(/secret_id|certificate,|last_invoice_hash/);
  });

  it('only the server can store, fail or read signing material', () => {
    for (const f of ['zatca_finish_onboarding(uuid, text, text, text, text, text, timestamptz, text, jsonb, uuid)',
                     'zatca_onboarding_failed(uuid, text, jsonb)', 'zatca_signing_material(uuid)']) {
      const esc = f.replace(/[()]/g, '\\$&');
      expect(SQL).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${esc}\\s+FROM PUBLIC, anon, authenticated;`));
      expect(SQL).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${esc}\\s+TO service_role;`));
    }
  });

  it('the user step checks the signed-in company, settings.write, Saudi and the national address', () => {
    const b = fn('zatca_begin_onboarding');
    expect(b).toMatch(/v_user IS NULL OR v_company IS NULL/);
    expect(b).toContain("auth_require('settings.write')");
    expect(b).toContain("'zatca:not_saudi'");
    for (const k of ['vat', 'cr', 'street', 'building_number', 'district', 'city', 'postal_code']) expect(b).toContain(`array_append(v_missing, '${k}')`);
    expect(b).not.toMatch(/v_missing \|\| '/);   // text[] || 'x' reads 'x' as an array literal (found on staging)
    expect(SQL).toMatch(/REVOKE ALL ON FUNCTION public\.zatca_begin_onboarding\(text\) FROM PUBLIC, anon;/);
  });

  it('a new environment starts a new chain; documents remember theirs', () => {
    expect(fn('zatca_finish_onboarding')).toMatch(/ELSE 0 END/);
    expect(SQL).toMatch(/e_invoice_documents_zatca_env_icv\s+ON public\.e_invoice_documents \(company_id, zatca_environment, zatca_icv\)/);
    expect(fn('zatca_record_document')).toMatch(/p_kind, p_icv, p_pih, p_invoice_hash, p_uuid, d\.environment/);
  });

  it('changes no books', () => {
    expect(SQL).not.toMatch(/(UPDATE|DELETE FROM|INSERT INTO) public\.(journal_entries|general_ledger|stock_ledger|invoices|credit_notes)\b/i);
  });
});

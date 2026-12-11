/**
 * phase194 — ZATCA Z1 migration: additive, re-runnable, server-only chain.
 * Static checks; the chain behaviour was exercised on staging.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const sql = readFileSync('supabase/migrations/20261222000001_phase194_zatca_z1_document.sql', 'utf8');

describe('phase194 ZATCA Z1', () => {
  it('is one transaction and only adds', () => {
    expect(sql).toMatch(/^BEGIN;/m);
    expect(sql).toMatch(/^COMMIT;/m);
    expect(sql).not.toMatch(/DROP\s+(TABLE|COLUMN|FUNCTION)/i);
    expect(sql).not.toMatch(/^\s*(UPDATE|DELETE FROM)\s+public\.(companies|contacts|e_invoice_documents)\b/im);
    for (const m of sql.matchAll(/ADD COLUMN (?!IF NOT EXISTS)/g)) expect(m).toBeNull();
  });

  it('keeps the old jurisdictions and formats when widening', () => {
    expect(sql).toContain("ARRAY['AE_VAT', 'IN_GST', 'SA_VAT']");
    expect(sql).toContain("ARRAY['india_gst_json', 'pint_ae_ubl', 'zatca_ubl']");
  });

  it('device table: RLS on, read-only to users', () => {
    expect(sql).toContain('ALTER TABLE public.zatca_devices ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('DROP POLICY IF EXISTS zatca_devices_read');
    expect(sql).toContain('REVOKE ALL ON public.zatca_devices FROM anon, authenticated');
    expect(sql).toContain('GRANT SELECT ON public.zatca_devices TO authenticated');
  });

  it('chain function: definer with search_path, locks the device, server only', () => {
    expect(sql).toContain('SECURITY DEFINER SET search_path = public, extensions');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain("d.status <> 'onboarded'");
    expect(sql).toContain('p_icv <> d.invoice_counter + 1 OR p_pih <> d.last_invoice_hash');
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.zatca_record_document\([^)]*\)\s+FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.zatca_record_document\([^)]*\)\s+TO service_role/);
  });

  it('has a check row', () => {
    for (const k of ['company_address', 'contact_address', 'devices_rls', 'format_widened', 'record_server_only', 'no_devices_yet'])
      expect(sql).toContain(k);
  });
});

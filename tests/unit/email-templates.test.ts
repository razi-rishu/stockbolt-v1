/**
 * The sign-in emails in supabase/templates/ are built by
 * scripts/build-email-templates.mjs. This keeps the files and the script in
 * step, and checks each email still carries the link or code Supabase fills in
 * (an email without {{ .ConfirmationURL }} would leave new users unable to sign up).
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { TEMPLATES } from '../../scripts/build-email-templates.mjs';

const root = path.resolve(__dirname, '../..');

describe('sign-in email templates', () => {
  it('the logo the emails load is in the website files', () => {
    expect(existsSync(path.join(root, 'public/email/stockbolt-mark.png'))).toBe(true);
  });

  for (const t of TEMPLATES) {
    it(`${t.file} matches the build script (run: node scripts/build-email-templates.mjs)`, () => {
      expect(readFileSync(path.join(root, 'supabase/templates', t.file), 'utf8')).toBe(t.html);
    });

    it(`${t.file} carries what Supabase fills in`, () => {
      const need = t.file === 'reauthentication.html' ? '{{ .Token }}' : '{{ .ConfirmationURL }}';
      expect(t.html).toContain(need);
      expect(t.html).toContain('https://www.stockbolt.online/email/stockbolt-mark.png');
      expect(t.html).toMatch(/dir="rtl"/);
      expect(t.subject.length).toBeLessThan(60);
      // Go templates: every {{ if }} is closed.
      expect((t.html.match(/\{\{ if /g) ?? []).length).toBe((t.html.match(/\{\{ end \}\}/g) ?? []).length);
    });
  }
});

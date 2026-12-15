/**
 * Email button + dialog for documents and statements (plan item 6.4).
 *
 * StockBolt does not send anything (Rashid, 2026-12-15): it opens the PDF page
 * so the file can be saved, and then the person's own email app with the email
 * already written. A web page cannot attach the file, so the dialog says to.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FileDown, Mail } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { mailtoLink } from '@/lib/mailto';
import { isNative } from '@/lib/platform';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';

interface Props {
  /** Text set under `emailDoc`: which email is written. */
  kind: 'invoice' | 'quote' | 'purchase_order' | 'statement';
  contact_id: string | null | undefined;
  /** The print page, e.g. /print/invoice/<id>. */
  pdf_url: string;
  /** Filled into the subject and message: number, amount, date… */
  values: Record<string, string>;
}

export function EmailDocument({ kind, contact_id, pdf_url, values }: Props) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const [open, setOpen] = useState(false);
  const { data: contact } = useQuery({ queryKey: ['contact', contact_id], queryFn: () => getAdapter().contacts.getById(contact_id!), enabled: open && !!contact_id });
  const { data: company } = useQuery({ queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), enabled: open && !!company_id });
  return (
    <>
      <Button variant="ghost" size="sm" data-testid="email-open" onClick={() => setOpen(true)}>
        <Mail size={15} aria-hidden="true" /> {t('emailDoc.button')}
      </Button>
      <Modal size="dialog" width="lg" open={open} onClose={() => setOpen(false)} title={t(`emailDoc.${kind}.title`, values)}>
        {contact && company
          ? <EmailForm kind={kind} pdf_url={pdf_url} to={contact.email ?? ''} values={{ ...values, name: contact.name, company: company.name }} />
          : <p className="sb-form-hint">{t('common.loading')}</p>}
      </Modal>
    </>
  );
}

function EmailForm({ kind, pdf_url, to: known, values }: { kind: Props['kind']; pdf_url: string; to: string; values: Record<string, string> }) {
  const { t } = useTranslation();
  const [to, setTo] = useState(known);
  const [subject, setSubject] = useState(() => t(`emailDoc.${kind}.subject`, values));
  const [body, setBody] = useState(() => t(`emailDoc.${kind}.body`, values));
  return (
    <div className="sb-ocean sb-form sb-modal-form" data-testid="email-dialog">
      <Input label={t('emailDoc.to')} type="email" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} hint={known ? undefined : t('emailDoc.no_address')} data-testid="email-to" />
      <Input label={t('emailDoc.subject')} value={subject} onChange={(e) => setSubject(e.target.value)} data-testid="email-subject" />
      <label className="flex flex-col gap-1 text-sm font-medium text-ink-secondary">
        {t('emailDoc.message')}
        <textarea rows={8} className="sb-field" style={{ height: 'auto', paddingBlock: 10 }} value={body} onChange={(e) => setBody(e.target.value)} data-testid="email-body" />
      </label>
      <p className="sb-form-hint">{isNative() ? t('emailDoc.how_app') : t('emailDoc.how')}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" data-testid="email-pdf" onClick={() => window.open(`${pdf_url}${pdf_url.includes('?') ? '&' : '?'}autoprint=1`, '_blank')}>
          <FileDown size={15} aria-hidden="true" /> {t('emailDoc.save_pdf')}
        </Button>
        <a className="sb-primary-btn sb-btn-inline" href={mailtoLink(to, subject, body)} data-testid="email-go">
          <Mail size={15} aria-hidden="true" /> {t('emailDoc.open_email')}
        </a>
      </div>
    </div>
  );
}

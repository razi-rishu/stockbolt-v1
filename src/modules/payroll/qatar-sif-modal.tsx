/**
 * Qatar WPS SIF export window (country queue item 10). The employer
 * identifiers are remembered on the company for next month (the same columns
 * the UAE file uses: establishment ID and the employer's bank code).
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';
import { getAdapter } from '@/data/index';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import type { BankAccountRow, EmployeeRow, PayrollRunItemRow, PayrollRunRow } from '@/data/adapter';
import { buildQatarSif, downloadQatarSif, type QatarSifResult } from './qatar-sif';

export function QatarSifModal({ run, items, employees, banks, company, company_id, onClose }: {
  run: PayrollRunRow; items: PayrollRunItemRow[]; employees: EmployeeRow[]; banks: BankAccountRow[];
  company: { mol_establishment_id?: string | null; wps_routing_code?: string | null } | null | undefined;
  company_id: string; onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [eid, setEid] = useState(company?.mol_establishment_id ?? '');
  const [bank, setBank] = useState(company?.wps_routing_code ?? '');
  const [iban, setIban] = useState((banks.find(b => b.is_default && b.iban) ?? banks.find(b => b.iban))?.iban ?? '');
  const [res, setRes] = useState<QatarSifResult | null>(null);
  const ready = /^\d+$/.test(eid.trim()) && bank.trim() !== '' && /^QA\d{2}[A-Z0-9]{25}$/i.test(iban.replace(/\s+/g, ''));

  const generate = async () => {
    const r = buildQatarSif(run, items, employees, { establishmentId: eid, bankShortName: bank, payerIban: iban });
    setRes(r);
    if (r.count > 0) downloadQatarSif(r);
    try {
      await getAdapter().companies.update(company_id, { mol_establishment_id: eid.trim() || null, wps_routing_code: bank.trim().toUpperCase() || null });
      qc.invalidateQueries({ queryKey: ['company', company_id] });
    } catch { /* non-fatal: the file is already downloaded */ }
  };

  return (
    <Modal open onClose={onClose} title={t('payWps.qa_title', { run: run.run_number })}>
      <div className="sb-ocean sb-modal-form flex flex-col gap-4" data-testid="qa-sif">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input label={t('payWps.qa_eid')} dir="ltr" inputMode="numeric" value={eid} onChange={e => setEid(e.target.value)} data-testid="qa-sif-eid" />
          <Input label={t('payWps.qa_bank')} dir="ltr" value={bank} placeholder="QNB" onChange={e => setBank(e.target.value)} data-testid="qa-sif-bank" />
          <Input label={t('payWps.qa_iban')} dir="ltr" value={iban} placeholder="QA00XXXX0000000000000000000" onChange={e => setIban(e.target.value)} data-testid="qa-sif-iban" />
        </div>
        <p className="sb-info-note" style={{ fontSize: 13 }}>{t('payWps.qa_explain')}</p>
        {res && (
          <div className={`sb-alert ${res.skipped.length > 0 ? 'sb-alert-warn' : 'sb-alert-good'}`} data-testid="qa-sif-result">
            <p style={{ margin: 0, fontWeight: 600 }}>
              {t('payOcean.wps_done', { file: res.fileName, count: res.count })}{' '}
              <bdi dir="ltr">QAR {res.total.toLocaleString('en-US', { minimumFractionDigits: 2 })}</bdi>
            </p>
            {res.skipped.length > 0 && (
              <ul style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>
                {res.skipped.map(s => <li key={s.name}>{t('payOcean.wps_missing', { name: s.name, fields: s.missing.join(', ') })}</li>)}
              </ul>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>{t('common.close')}</Button>
          <Button disabled={!ready} onClick={generate} data-testid="qa-sif-generate">
            <Download size={15} aria-hidden="true" /> {t('payOcean.wps_generate')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

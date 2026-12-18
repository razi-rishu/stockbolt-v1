/**
 * India e-way bill panel (phase202, queue item 12b) — on a confirmed invoice of
 * an India company. The user types the transport (Part B), downloads the
 * bulk-upload file for the e-way bill portal, uploads it there, and records the
 * 12-digit number the portal gives. Screen only, never printed.
 */
import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useHasPermission } from '@/hooks/use-permissions';
import { Button } from '@/ui/button';
import { Modal } from '@/ui/modal';
import { Input } from '@/ui/input';
import { downloadBlob } from '@/lib/io-export';
import { formatCurrency, formatDate } from '@/lib/locale';
import { buildCanonicalInvoice, type CanonicalInvoice } from '@/lib/einvoice/canonical';
import { assembleCanonicalFromInvoice } from '@/lib/einvoice/from-invoice';
import { uqcForUnitCode } from '@/lib/einvoice/unit-codes';
import {
  buildEwayBill, checkEwayInput, cleanVehicleNo, ewayConsignmentValue, ewayGoodsLines, ewayValidityDays,
  EWAY_THRESHOLD_INR, type EwayTransport, type TransMode,
} from '@/lib/einvoice/eway-bill';
import { normaliseTaxId } from '@/core/global-config/tax-registration';
import type { ContactRow, EwayBillRow, InvoiceRow, ProductRow } from '@/data/adapter';
import { einvoiceErrorText } from './einvoice-panel';

const EMPTY: EwayTransport = {
  trans_mode: 1, distance_km: 0, transporter_id: null, transporter_name: null,
  trans_doc_no: null, trans_doc_date: null, vehicle_no: null, vehicle_type: 'R',
};
/** yyyy-mm-dd in the user's own time zone (toISOString is UTC: early in the day it gives yesterday). */
function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const SELECT = 'h-10 w-full rounded-input border border-border-strong bg-surface-subtle px-4 text-sm focus:border-brand-500 focus:outline-none';

interface Props { invoice: InvoiceRow; customer: ContactRow | null; products: ProductRow[] }

export function EwayBillPanel({ invoice, customer, products }: Props) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const canWrite = useHasPermission('sales.write');
  const qc = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const { data: company } = useQuery({ queryKey: ['company', company_id], queryFn: () => getAdapter().companies.getById(company_id!), enabled: !!company_id });
  const india = company?.country_code === 'IN';
  const { data: items = [] } = useQuery({ queryKey: ['invoice_items_einv', invoice.id], queryFn: () => getAdapter().invoices.getItems(invoice.id), enabled: india });
  const { data: units = [] } = useQuery({ queryKey: ['units', company_id], queryFn: () => getAdapter().units.list(company_id!), enabled: india && !!company_id });
  const key = ['eway_bill', invoice.id];
  const { data: ewb } = useQuery({ queryKey: key, queryFn: () => getAdapter().ewayBills.getForInvoice(invoice.id), enabled: india });

  const canonical = useMemo<CanonicalInvoice | null>(() => {
    if (!company || !india) return null;
    const unitCodeById = Object.fromEntries(units.map((u) => [u.id, uqcForUnitCode(u.code)]));
    return buildCanonicalInvoice(assembleCanonicalFromInvoice({ company, invoice, customer, items, products, unitCodeById }));
  }, [company, india, invoice, customer, items, products, units]);

  const cancelMutation = useMutation({
    meta: { success: 'toastOk.cancelled' },
    mutationFn: () => getAdapter().ewayBills.cancel(ewb!.id),
    onSuccess: () => { setCancelOpen(false); qc.invalidateQueries({ queryKey: key }); },
  });

  if (!india || !canonical || ewayGoodsLines(canonical).length === 0) return null;
  const value = ewayConsignmentValue(canonical);
  const status = ewb?.status ?? 'none';

  return (
    <div className="sb-ocean sb-card sb-doc-card" style={{ background: 'var(--sb-surface)' }} data-testid="eway-bill-panel">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="sb-doc-card-title" style={{ margin: 0 }}>{t('eway.title')}</h3>
        <span className={status === 'generated' ? 'sb-pill sb-pill-good' : 'sb-pill sb-pill-muted'} style={{ marginTop: 0 }}>
          {t(`eway.status_${status}`)}
        </span>
      </div>
      <p className="mb-3 text-xs text-ink-secondary">
        {t(value > EWAY_THRESHOLD_INR ? 'eway.needed' : 'eway.not_needed', { value: formatCurrency(value, 'INR') })}
      </p>

      {ewb?.status === 'generated' && (
        <div className="mb-3 text-xs text-ink-secondary">
          <p>{t('eway.number')}: <span className="font-mono text-ink-primary" dir="ltr">{ewb.ewb_number}</span></p>
          <p>{t('eway.generated_on')}: <bdi dir="ltr">{formatDate(ewb.ewb_date)}</bdi>
            {ewb.valid_until && <> · {t('eway.valid_until')}: <bdi dir="ltr">{formatDate(ewb.valid_until)}</bdi></>}</p>
          {ewb.vehicle_no && <p>{t('eway.vehicle_no')}: <span className="font-mono" dir="ltr">{ewb.vehicle_no}</span></p>}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {canWrite && ewb?.status !== 'generated' && (
          <Button size="sm" onClick={() => setFormOpen(true)}>{t(ewb ? 'eway.edit_transport' : 'eway.prepare')}</Button>
        )}
        {ewb?.payload != null && (
          <Button size="sm" variant="secondary"
            onClick={() => downloadBlob(JSON.stringify(ewb.payload, null, 2), `eway-bill-${invoice.invoice_number}.json`, 'application/json')}>
            {t('eway.download_again')}
          </Button>
        )}
        {canWrite && ewb?.status === 'draft' && ewb.payload != null && (
          <Button size="sm" onClick={() => setRecordOpen(true)}>{t('eway.record')}</Button>
        )}
        {canWrite && ewb && <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}>{t('eway.cancel')}</Button>}
      </div>

      {formOpen && (
        <TransportForm invoice={invoice} canonical={canonical} existing={ewb ?? null}
          onClose={() => setFormOpen(false)}
          onSaved={() => { setFormOpen(false); qc.invalidateQueries({ queryKey: key }); }} />
      )}
      {recordOpen && ewb && (
        <RecordForm ewb={ewb} onClose={() => setRecordOpen(false)}
          onSaved={() => { setRecordOpen(false); qc.invalidateQueries({ queryKey: key }); }} />
      )}
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title={t('eway.cancel')} size="dialog">
        <p className="mb-4 text-sm text-ink-secondary">{t(ewb?.status === 'generated' ? 'eway.cancel_generated_help' : 'eway.cancel_draft_help')}</p>
        {cancelMutation.error && <p className="sb-alert sb-alert-danger mb-2 text-xs" role="alert">{einvoiceErrorText(cancelMutation.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setCancelOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={() => cancelMutation.mutate()} disabled={cancelMutation.isPending}>{t('eway.cancel_confirm')}</Button>
        </div>
      </Modal>
    </div>
  );
}

// ── Part B: transport, then download the file ────────────────────────────────
function TransportForm({ invoice, canonical, existing, onClose, onSaved }: {
  invoice: InvoiceRow; canonical: CanonicalInvoice; existing: EwayBillRow | null; onClose: () => void; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { company_id } = useAuthStore();
  const [f, setF] = useState<EwayTransport>(existing ? {
    trans_mode: existing.trans_mode as TransMode, distance_km: existing.distance_km,
    transporter_id: existing.transporter_id, transporter_name: existing.transporter_name,
    trans_doc_no: existing.trans_doc_no, trans_doc_date: existing.trans_doc_date,
    vehicle_no: existing.vehicle_no, vehicle_type: existing.vehicle_type,
  } : EMPTY);
  const set = (patch: Partial<EwayTransport>) => setF((p) => ({ ...p, ...patch }));
  const transport: EwayTransport = {
    ...f,
    vehicle_no: f.vehicle_no ? cleanVehicleNo(f.vehicle_no) : null,
    transporter_id: f.transporter_id ? normaliseTaxId(f.transporter_id) : null,
    transporter_name: f.transporter_name?.trim() || null,
    trans_doc_no: f.trans_doc_no?.trim() || null,
    trans_doc_date: f.trans_doc_date || null,
  };
  const issues = checkEwayInput(canonical, transport);

  const save = useMutation({
    mutationFn: async () => {
      const file = buildEwayBill(canonical, transport);
      await getAdapter().ewayBills.saveDraft({ company_id: company_id!, invoice_id: invoice.id, id: existing?.id ?? null, transport, payload: file });
      downloadBlob(JSON.stringify(file, null, 2), `eway-bill-${invoice.invoice_number}.json`, 'application/json');
    },
    onSuccess: onSaved,
  });

  return (
    <Modal open onClose={onClose} title={t('eway.transport_title', { number: invoice.invoice_number })}>
      <p className="mb-4 text-sm text-ink-secondary">{t('eway.transport_help')}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary" htmlFor="ewb-mode">{t('eway.mode')}</label>
          <select id="ewb-mode" className={SELECT} value={f.trans_mode} onChange={(e) => set({ trans_mode: Number(e.target.value) as TransMode })}>
            {[1, 2, 3, 4].map((m) => <option key={m} value={m}>{t(`eway.mode_${m}`)}</option>)}
          </select>
        </div>
        <Input label={t('eway.distance')} type="number" min={0} max={4000} step={1} dir="ltr" hint={t('eway.distance_hint')}
          value={String(f.distance_km)} onChange={(e) => set({ distance_km: Math.trunc(Number(e.target.value) || 0) })} />
        {f.trans_mode === 1 && <>
          <Input label={t('eway.vehicle_no')} dir="ltr" placeholder="KA01AB1234" autoComplete="off"
            value={f.vehicle_no ?? ''} onChange={(e) => set({ vehicle_no: e.target.value })} />
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary" htmlFor="ewb-vtype">{t('eway.vehicle_type')}</label>
            <select id="ewb-vtype" className={SELECT} value={f.vehicle_type} onChange={(e) => set({ vehicle_type: e.target.value as 'R' | 'O' })}>
              <option value="R">{t('eway.vehicle_regular')}</option>
              <option value="O">{t('eway.vehicle_odc')}</option>
            </select>
          </div>
        </>}
        <Input label={t('eway.transporter_id')} dir="ltr" autoComplete="off" maxLength={15}
          value={f.transporter_id ?? ''} onChange={(e) => set({ transporter_id: e.target.value })} />
        <Input label={t('eway.transporter_name')} value={f.transporter_name ?? ''} onChange={(e) => set({ transporter_name: e.target.value })} />
        <Input label={t(f.trans_mode === 1 ? 'eway.trans_doc_no_road' : 'eway.trans_doc_no')} dir="ltr" maxLength={15}
          value={f.trans_doc_no ?? ''} onChange={(e) => set({ trans_doc_no: e.target.value })} />
        <Input label={t('eway.trans_doc_date')} type="date" dir="ltr"
          value={f.trans_doc_date ?? ''} onChange={(e) => set({ trans_doc_date: e.target.value })} />
      </div>

      {issues.length > 0 && (
        <div className="sb-alert sb-alert-warn mt-4 text-xs" role="status">
          <p className="mb-1 font-medium">{t('eway.missing_title')}</p>
          <ul className="list-inside list-disc">{issues.map((i, n) => <li key={n}>{t(i.key, { item: i.line ?? '' })}</li>)}</ul>
        </div>
      )}
      {save.error && <p className="sb-alert sb-alert-danger mt-3 text-xs" role="alert">{einvoiceErrorText(save.error)}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
        <Button onClick={() => save.mutate()} disabled={issues.length > 0 || save.isPending}>{t('eway.save_download')}</Button>
      </div>
    </Modal>
  );
}

// ── The number the portal gave ───────────────────────────────────────────────
function RecordForm({ ewb, onClose, onSaved }: { ewb: EwayBillRow; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const today = localIso(new Date());
  const [num, setNum] = useState('');
  const [date, setDate] = useState(today);
  const [until, setUntil] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + ewayValidityDays(ewb.distance_km, ewb.vehicle_type));
    return localIso(d);
  });
  const clean = num.replace(/\s/g, '');
  const ok = /^[0-9]{12}$/.test(clean) && !!date;
  const save = useMutation({
    mutationFn: () => getAdapter().ewayBills.markGenerated(ewb.id, { ewb_number: clean, ewb_date: date, valid_until: until || null }),
    onSuccess: onSaved,
  });
  return (
    <Modal open onClose={onClose} title={t('eway.record')} size="dialog">
      <p className="mb-4 text-sm text-ink-secondary">{t('eway.record_help')}</p>
      <div className="grid gap-4">
        <Input label={t('eway.number')} dir="ltr" inputMode="numeric" maxLength={14} placeholder="123456789012"
          value={num} onChange={(e) => setNum(e.target.value)}
          error={num && !/^[0-9]{12}$/.test(clean) ? t('eway.number_invalid') : undefined} />
        <Input label={t('eway.generated_on')} type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label={t('eway.valid_until')} type="date" dir="ltr" hint={t('eway.valid_until_hint')} value={until} onChange={(e) => setUntil(e.target.value)} />
      </div>
      {save.error && <p className="sb-alert sb-alert-danger mt-3 text-xs" role="alert">{einvoiceErrorText(save.error)}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
        <Button onClick={() => save.mutate()} disabled={!ok || save.isPending}>{t('common.save')}</Button>
      </div>
    </Modal>
  );
}

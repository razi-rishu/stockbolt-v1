/**
 * phase227 — Apply credit: use a customer's or supplier's money on account
 * (every advance / overpayment with something left) against any number of
 * their open invoices or bills, in one step.
 *
 * Routes: /sales/apply-credit/:contactId and /purchasing/apply-credit/:contactId
 *   ?doc=<id>      that invoice / bill starts chosen (opened from the document)
 *   ?payment=<id>  only that payment's credit starts ticked (opened from it)
 *
 * Replaces the old one-payment, one-document pop-up. Posting is unchanged:
 * the database applies each piece through the existing apply engine.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import type { CreditSource } from '@/data/adapter';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import { BackButton } from '@/ui/back-button';
import { useCompanyCurrency } from '@/hooks/use-company-currency';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { fmtMoney, moneyEpsilon } from '@/lib/money';
import { errorText } from '@/lib/plain-error';
import { fillOldestFirst, planApply, planLines, type ApplyRowState } from '@/lib/apply-credit';
import { CreditSourcesCard, CreditTotals, DocsTable, type OpenDoc } from './apply-credit-parts';

type Side = 'customer' | 'vendor';

function useOpenDocs(side: Side, company_id: string | null, contactId: string | undefined) {
  return useQuery<OpenDoc[]>({
    queryKey: ['apply_credit_docs', side, company_id, contactId],
    enabled: !!company_id && !!contactId,
    queryFn: async () => {
      if (side === 'vendor') {
        const bills = await getAdapter().vendorBills.listOpenForSupplier(company_id!, contactId!);
        return bills.map(b => ({ id: b.id, number: b.bill_number, date: String(b.date), due_date: b.due_date ? String(b.due_date) : null, total: Number(b.total_amount), owed: b.outstanding }));
      }
      const invs = await getAdapter().invoices.listOpenForContact(company_id!, contactId!);
      return invs.map(i => ({ id: i.id, number: i.invoice_number, date: String(i.date), due_date: i.due_date ? String(i.due_date) : null, total: Number(i.total_amount), owed: i.outstanding }));
    },
  });
}

export default function ApplyCreditPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { contactId } = useParams();
  const [search] = useSearchParams();
  const side: Side = useLocation().pathname.startsWith('/purchasing') ? 'vendor' : 'customer';
  const company_id = useAuthStore(s => s.company_id);
  const code = useCompanyCurrency();
  const fmt = (n: number) => fmtMoney(n, code);
  const invalidateBooks = useInvalidateBooks();
  const startDoc = search.get('doc');
  const startPayment = search.get('payment');

  const contactPage = side === 'vendor' ? `/contacts/suppliers/${contactId}` : `/contacts/customers/${contactId}`;
  const backTo = startDoc ? (side === 'vendor' ? `/purchasing/bills/${startDoc}` : `/sales/invoices/${startDoc}`)
    : startPayment ? `${side === 'vendor' ? '/purchasing/payments' : '/sales/payments'}/${startPayment}` : contactPage;

  const { data: contact } = useQuery({
    queryKey: ['contact', contactId], enabled: !!contactId,
    queryFn: () => getAdapter().contacts.getById(contactId!),
  });
  const { data: sources = [], isLoading: loadingSources } = useQuery<CreditSource[]>({
    queryKey: ['credit_sources', side, company_id, contactId], enabled: !!company_id && !!contactId,
    queryFn: () => getAdapter().credits.listSources(company_id!, contactId!, side),
  });
  const { data: ledger } = useQuery<number>({
    queryKey: ['advance_balance', company_id, contactId, side === 'vendor' ? '1400' : '2400'],
    enabled: !!company_id && !!contactId,
    queryFn: () => getAdapter().contacts.getAdvanceBalance(company_id!, contactId!, side === 'vendor' ? '1400' : '2400'),
  });
  const { data: docs = [], isLoading: loadingDocs } = useOpenDocs(side, company_id, contactId);

  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [rows, setRows] = useState<Record<string, ApplyRowState> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const confirmLeave = useUnsavedChangesGuard(dirty);

  const pickedIds = useMemo(() => picked ?? new Set(
    sources.filter(s => !startPayment || s.id === startPayment).map(s => s.id)), [picked, sources, startPayment]);
  const fromSources = sources.filter(s => pickedIds.has(s.id)).reduce((a, s) => a + s.money_left, 0);
  // The ledger can hold less than the payments say (a refund, a journal):
  // the database caps at it, so the screen does too.
  const ledgerShort = ledger !== undefined && ledger < fromSources - moneyEpsilon(code);
  const credit = Math.max(ledger !== undefined ? Math.min(fromSources, ledger) : fromSources, 0);

  // First load: the document we came from, else oldest first.
  useEffect(() => {
    if (rows !== null || loadingDocs || loadingSources || ledger === undefined) return;
    if (startDoc && docs.some(d => d.id === startDoc)) setRows({ [startDoc]: { selected: true, mode: 'full', custom: '' } });
    else setRows(fillOldestFirst(docs, credit, code));
  }, [rows, loadingDocs, loadingSources, ledger, docs, startDoc, credit, code]);

  const state = rows ?? {};
  const plan = planApply(docs, state, credit, code);

  const save = useMutation({
    meta: { success: 'toastOk.applied' },
    mutationFn: () => {
      const all = sources.every(s => pickedIds.has(s.id));
      return getAdapter().credits.apply(side, contactId!, planLines(docs, plan), all ? null : [...pickedIds]);
    },
    onSuccess: async () => {
      setDirty(false);
      await invalidateBooks();
      navigate(backTo);
    },
    onError: (e: unknown) => setError(errorText(e)),
  });

  const change = (id: string, next: ApplyRowState) => { setRows({ ...state, [id]: next }); setDirty(true); };
  const toggleSource = (id: string) => {
    const next = new Set(pickedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPicked(next); setDirty(true);
  };
  const ccy = ccyLabel(code);
  const today = new Date().toISOString().slice(0, 10);
  const name = contact?.name ?? '';
  const loading = loadingDocs || loadingSources;

  return (
    <div className="sb-ocean sb-docx" data-testid="apply-credit-page">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to={backTo} label={t('applyCredit.back')} confirm={confirmLeave} />
          <span className="sb-doc-bar-no">{t('applyCredit.title')}{name ? ` · ${name}` : ''}</span>
        </div>
      </div>
      {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}

      {!loading && credit <= moneyEpsilon(code) ? (
        <div className="sb-card sb-doc-card"><p className="text-ink-secondary">{t('applyCredit.no_credit')}</p></div>
      ) : !loading && docs.length === 0 ? (
        <div className="sb-card sb-doc-card"><p className="text-ink-secondary">{t(side === 'vendor' ? 'applyCredit.no_bills' : 'applyCredit.no_invoices')}</p></div>
      ) : (
        <>
          <CreditTotals ccy={ccy} fmt={fmt} credit={credit} plan={plan} ledgerShort={ledgerShort} />
          {sources.length > 1 && (
            <CreditSourcesCard sources={sources} picked={pickedIds} onToggle={toggleSource} fmt={fmt}
              base={side === 'vendor' ? '/purchasing/payments' : '/sales/payments'} />
          )}
          <div className="sb-card sb-doc-card sb-doc-lines">
            <div className="sb-doc-lines-head" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t(side === 'vendor' ? 'applyCredit.bills_title' : 'applyCredit.invoices_title')}</h2>
                <p className="sb-form-hint" style={{ margin: '4px 0 0' }}>{t('applyCredit.docs_hint')}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => { setRows(fillOldestFirst(docs, credit, code)); setDirty(true); }}>{t('applyCredit.fill_oldest')}</Button>
                <Button size="sm" variant="ghost" onClick={() => { setRows({}); setDirty(true); }}>{t('applyCredit.clear')}</Button>
              </div>
            </div>
            <DocsTable side={side} docs={docs} state={state} plan={plan} fmt={fmt} today={today} onChange={change} />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="text-sm text-ink-secondary">{t('applyCredit.posts_today')}</span>
            <Button variant="ghost" onClick={() => { if (confirmLeave()) navigate(backTo); }}>{t('common.cancel')}</Button>
            <Button onClick={() => { setError(''); save.mutate(); }} disabled={!plan.canSave || save.isPending}>
              {save.isPending ? t('common.saving') : t('applyCredit.apply_btn', { amount: `${ccy} ${fmt(plan.total)}` })}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

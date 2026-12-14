import { useState, useCallback, useEffect, useRef } from 'react';
import { ApprovalPanel } from '@/components/approvals/approval-panel';
import { useApprovalGate, useDocApproval } from '@/components/approvals/use-approval';
import { formatDate } from '@/lib/locale';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';
import { postJournalEntry, reverseJournalEntry, JournalValidationError } from '@/core/gl/posting-engine';
import { validateLines, assertMapping } from '@/core/gl/journal-validator';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { Button } from '@/ui/button';
import { DocumentActivity } from '@/components/document-activity';
import { BackButton } from '@/ui/back-button';
import { Input } from '@/ui/input';
import { SearchableSelect } from '@/ui/searchable-select';
import { Pencil, Copy, Undo2, Plus, X, Repeat, Send } from 'lucide-react';
import '@/styles/stockbolt-ocean-teal.css';
import { buildCoaTreeOptions, coaOptionLabel } from '@/core/seeds/coa-tree';
import type { JELine, JournalEntryRow, GeneralLedgerRow, CoaRow, ContactRow } from '@/data/adapter';

import { moneyFractionDigits, moneyStep } from '@/lib/money';
/**
 * S5 — control accounts are per-party by nature. A line hitting one of these
 * without a party still balances and still passes every invariant, but it
 * moves the control account while the customer's or supplier's own sub-ledger
 * stays put — the two then disagree permanently and nothing detects it.
 */
// Values are i18n keys (jeOcean.ctrl_*), resolved where they are shown.
const CONTROL_ACCOUNTS: Record<string, string> = {
  '1200': 'jeOcean.ctrl_1200',
  '2100': 'jeOcean.ctrl_2100',
  '2400': 'jeOcean.ctrl_2400',
  '1400': 'jeOcean.ctrl_1400',
};

interface LineRow extends JELine {
  _key: number;
}

let _keySeq = 0;
function newLine(): LineRow {
  return { _key: ++_keySeq, account_code: '', debit: 0, credit: 0, description: '' };
}

function fmt(n: number) {
  return n.toLocaleString('en-US', moneyFractionDigits());
}

type RepeatFreq = 'days' | 'weekly' | 'monthly' | 'yearly';

/**
 * Step a base date forward by `i` intervals. Used to generate the schedule
 * of dates for a recurring journal entry. Monthly keeps the same day-of-month
 * (clamped to the last day for short months, so Jan-31 → Feb-28).
 */
function addInterval(baseISO: string, freq: RepeatFreq, everyN: number, i: number): string {
  const d = new Date(baseISO + 'T00:00:00');
  if (freq === 'days')        d.setDate(d.getDate() + everyN * i);
  else if (freq === 'weekly') d.setDate(d.getDate() + 7 * i);
  else if (freq === 'yearly') d.setFullYear(d.getFullYear() + i);
  else { // monthly
    const targetDay = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + i);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(targetDay, lastDay));
  }
  return d.toISOString().slice(0, 10);
}

export default function JournalEntryEditorPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const location = useLocation();
  const { company_id } = useAuthStore();
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();   // Phase 14.14k

  const [description, setDescription] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [lines, setLines] = useState<LineRow[]>([newLine(), newLine()]);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const confirmLeave = useUnsavedChangesGuard(dirty);

  // Recurring controls — when `repeat` is on, a single Post creates `count`
  // journal entries, one per stepped date starting from the date above.
  const [repeat, setRepeat] = useState(false);
  const [freq, setFreq] = useState<RepeatFreq>('monthly');
  const [everyN, setEveryN] = useState(1);   // only used for the "days" frequency
  const [count, setCount] = useState(12);

  // Clone seed — a Duplicate action navigates here with the source entry's
  // lines in router state. Seed the form once per navigation (date resets to
  // today). Works whether we arrive fresh at /new or duplicate in-place from
  // a view page (same component instance, so we key off location.key).
  //
  // Edit sends `editOf` as well. Nothing is reversed on the way in: the
  // original is reversed only when the corrected entry is posted, so backing
  // out of the editor leaves the books exactly as they were.
  const seededKey = useRef<string | null>(null);
  const [editOf, setEditOf] = useState<{ id: string; entry_number: string } | null>(null);
  // phase150 — resubmitting a rejected journal keeps its approval id.
  const [resubmitId, setResubmitId] = useState<string | null>(null);
  useEffect(() => {
    const st = location.state as {
      cloneFrom?: { description?: string; date?: string; lines: { account_code: string; debit: number; credit: number; description?: string; contact_id?: string }[] };
      editOf?: { id: string; entry_number: string };
      resubmitId?: string;
    } | null;
    const seed = st?.cloneFrom;
    if (!seed || seededKey.current === location.key) return;
    seededKey.current = location.key;
    setEditOf(st?.editOf ?? null);
    setResubmitId(st?.resubmitId ?? null);
    if (st?.editOf) setRepeat(false);
    setDescription(seed.description ?? '');
    setLines(
      seed.lines.length
        ? seed.lines.map((l) => ({ _key: ++_keySeq, account_code: l.account_code, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, description: l.description ?? '', contact_id: l.contact_id || undefined }))
        : [newLine(), newLine()],
    );
    // An edit keeps the entry's own date; a duplicate starts from today.
    setDate((st?.editOf || st?.resubmitId) && seed.date ? seed.date : new Date().toISOString().slice(0, 10));
    // A duplicate is unsaved data — warn if the user backs out. An untouched
    // edit is not: leaving it changes nothing.
    setDirty(!st?.editOf);
  }, [location.key, location.state]);

  // View mode: load existing JE
  const { data: existingJE } = useQuery<JournalEntryRow | null>({
    queryKey: ['je', id],
    queryFn: () => getAdapter().accounting.getJEById(id!),
    enabled: !isNew && !!id,
  });
  const { data: glLines = [] } = useQuery<GeneralLedgerRow[]>({
    queryKey: ['je_lines', id],
    queryFn: () => getAdapter().accounting.getGLLines(id!),
    enabled: !isNew && !!id,
  });

  // Phase 12.51 — full chart of accounts for the account picker. Cached
  // app-wide so the same query is shared with the JE list, CoA page and
  // Settings hub. Only ACTIVE accounts are pickable on a new manual JE.
  const { data: coa = [] } = useQuery<CoaRow[]>({
    queryKey: ['coa', company_id],
    queryFn: () => getAdapter().coa.list(company_id!),
    enabled: !!company_id,
  });
  // Phase 14.13b — build dropdown options in TREE order so sub-accounts
  // appear indented under their parent (e.g. "1110 Bank Account (Main)"
  // followed by "↳ 1111 Bank — Emirates NBD" etc.). Type either the code
  // or any part of the name to find them.
  const accountOpts = buildCoaTreeOptions(coa.filter((a) => a.is_active))
    .map(({ row, depth }) => ({ value: row.code, label: coaOptionLabel(row, depth) }));

  // S5 — the party for a line. general_ledger.contact_id and the posting
  // primitive have always supported this; only the editor never offered it.
  const { data: contacts = [] } = useQuery<ContactRow[]>({
    queryKey: ['contacts', company_id],
    queryFn: () => getAdapter().contacts.list(company_id!),
    enabled: !!company_id,
  });
  const contactOpts = contacts
    .filter((c) => c.is_active !== false)
    .map((c) => ({ value: c.id, label: c.name }));

  // Lines on a control account that name no party. Warned about, never
  // blocked: an aggregate opening entry is a legitimate reason to leave it
  // blank, and refusing to post would be worse than flagging it.
  const unattributed = lines.filter(
    (l) => CONTROL_ACCOUNTS[l.account_code] && !l.contact_id,
  );

  const totalDebit  = lines.reduce((s, l) => s + (Number(l.debit)  || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const isBalanced  = Math.abs(totalDebit - totalCredit) <= 0.01 && totalDebit > 0;

  function updateLine(key: number, field: keyof LineRow, value: string | number) {
    setLines((prev) => prev.map((l) => l._key === key ? { ...l, [field]: value } : l));
    setDirty(true);
  }

  function addLine() {
    setLines((prev) => [...prev, newLine()]);
    setDirty(true);
  }

  function removeLine(key: number) {
    setLines((prev) => prev.filter((l) => l._key !== key));
    setDirty(true);
  }

  // Date schedule for a recurring entry (just the start date when off).
  const scheduleDates = repeat
    ? Array.from({ length: Math.max(1, count) }, (_, i) => addInterval(date, freq, Math.max(1, everyN), i))
    : [date];

  const postMutation = useMutation({
    mutationFn: async () => {
      const cleanLines = lines.map(({ _key: _k, ...l }) => ({
        ...l,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        // S5 — an empty string would reach the RPC as ''::UUID and fail the
        // cast. Send the key only when a party was actually chosen.
        contact_id: l.contact_id || undefined,
      }));
      const adapter = getAdapter();
      // phase150 — needs approval: nothing is posted or reversed now; the journal
      // (all dates, and the entry it corrects) waits in its approval request.
      if (gate.needs(totalDebit)) {
        validateLines(cleanLines);
        assertMapping('manual', cleanLines);
        return {
          submit: {
            data: { source_type: 'manual', description: description || undefined, lines: cleanLines },
            dates: scheduleDates,
            ...(editOf ? { reverse_je_id: editOf.id } : {}),
          },
        };
      }
      if (editOf) {
        // Check the correction before touching the original, so a typo in
        // the form cannot leave the original reversed with nothing in its place.
        validateLines(cleanLines);
        assertMapping('manual', cleanLines);
        await reverseJournalEntry(editOf.id, adapter, 'Reversed to edit');
        // From here the original is gone; a retry must only post.
        setEditOf(null);
        qc.invalidateQueries({ queryKey: ['je', editOf.id] });
        try {
          await postJournalEntry({ source_type: 'manual', description: description || undefined, date, lines: cleanLines }, adapter);
        } catch (err) {
          throw new Error(t('jeOcean.edit_post_failed', { no: editOf.entry_number, msg: err instanceof Error ? err.message : String(err) }));
        }
        return { posted: 1 };
      }
      // Post one journal entry per scheduled date. Sequential so each gets
      // its own entry number and a mid-run failure stops cleanly.
      let posted = 0;
      try {
        for (const d of scheduleDates) {
          await postJournalEntry({ source_type: 'manual', description: description || undefined, date: d, lines: cleanLines }, adapter);
          posted++;
        }
      } catch (err) {
        if (posted > 0) {
          throw new Error(t('jeOcean.partial_post', { posted, total: scheduleDates.length, msg: err instanceof Error ? err.message : String(err) }));
        }
        throw err;
      }
      return { posted };
    },
    onSuccess: async (res) => {
      if ('submit' in res && res.submit) {
        const docId = resubmitId ?? crypto.randomUUID();
        gate.open({
          docId,
          confirmArgs: res.submit,
          onSent: () => { setDirty(false); navigate(`/accounting/journal-entries/pending/${docId}`); },
        });
        return;
      }
      setDirty(false);   // saved — drop the guard before navigating
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['journal_entries', company_id] });
      navigate('/accounting/journal-entries');
    },
    onError: (err) => {
      setError(err instanceof JournalValidationError || err instanceof Error ? err.message : t('common.error'));
    },
  });

  const reverseMutation = useMutation({
    mutationFn: async () => reverseJournalEntry(id!, getAdapter()),
    onSuccess: async () => {
      await invalidateBooks();
      qc.invalidateQueries({ queryKey: ['journal_entries', company_id] });
      qc.invalidateQueries({ queryKey: ['je', id] });
      navigate('/accounting/journal-entries');
    },
    onError: () => setError(t('common.error')),
  });

  // phase150 — approvals: a journal whose total needs approval is sent, not posted;
  // an approved journal is reversed or corrected only by an admin.
  const gate = useApprovalGate('journal_entry');
  const appr = useDocApproval('journal_entry', isNew ? null : id);
  const approvalLocked = appr.approved && !appr.isAdmin;
  const needsApproval = gate.needs(totalDebit);

  const handleSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    // phase209 — the server refuses these too; say so before posting.
    if (unattributed.length > 0) { setError(t('accounting.party_required')); return; }
    if (lines.some((l) => l.account_code === '1300')) { setError(t('accounting.inventory_not_in_journal')); return; }
    postMutation.mutate();
  }, [postMutation, unattributed.length, lines, t]);

  // View mode
  if (!isNew && existingJE) {
    const je = existingJE as any;
    // Only an ordinary manual entry can be edited or reversed here. A reversal
    // is itself a correction: reversing it puts the original back into the
    // books while the ledger still lists both as cancelled. A system entry is
    // voided from its own document, so the document and the books stay in step.
    const canChange = je.source_type === 'manual' && !je.reversed_by_id && !je.reversal_of_id && !approvalLocked;
    const lineSeed = () => (glLines as GeneralLedgerRow[]).map((gl) => ({
      account_code: (gl as any).account_code as string,
      debit: Number(gl.debit) || 0,
      credit: Number(gl.credit) || 0,
      description: gl.description ?? undefined,
      contact_id: gl.contact_id ?? undefined,
    }));
    return (
      // Ocean Teal (UI v1.1): look only — same lines, edit (reverse + copy),
      // duplicate and reverse actions.
      <div className="sb-ocean sb-docx" data-testid="je-view-ocean">
        <div className="sb-card sb-doc-bar">
          <div className="sb-doc-bar-id">
            <BackButton to="/accounting/journal-entries" label={t('accounting.je_title')} confirm={confirmLeave} />
            <bdi dir="ltr" className="sb-doc-bar-no">{existingJE.entry_number}</bdi>
            {je.reversed_by_id
              ? <span className="sb-pill sb-pill-bad" style={{ marginTop: 0 }}>{t('accounting.reversed')}</span>
              : <span className="sb-pill sb-pill-good" style={{ marginTop: 0 }}>{t('accounting.posted')}</span>}
          </div>
          <div className="sb-doc-bar-actions">
              {canChange && (
                <Button
                  size="sm"
                  onClick={() => navigate('/accounting/journal-entries/new', {
                    state: {
                      cloneFrom: { description: existingJE.description ?? undefined, date: existingJE.date, lines: lineSeed() },
                      editOf: { id: existingJE.id, entry_number: existingJE.entry_number },
                    },
                  })}
                  title={t('jeOcean.edit_title')}
                >
                  <Pencil size={15} aria-hidden="true" /> {t('common.edit') || 'Edit'}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate('/accounting/journal-entries/new', {
                  state: { cloneFrom: { description: existingJE.description ?? undefined, lines: lineSeed() } },
                })}
              >
                <Copy size={15} aria-hidden="true" /> {t('common.duplicate')}
              </Button>
              {canChange && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => { setError(''); reverseMutation.mutate(); }}
                  disabled={reverseMutation.isPending}
                >
                  <Undo2 size={15} aria-hidden="true" /> {t('accounting.reverse')}
                </Button>
              )}
          </div>
        </div>
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        {/* phase150 — a journal posted through approval says so; reversal is then admin-only. */}
        <ApprovalPanel docType="journal_entry" docId={existingJE.id} isDraft={false} />
        <div className="sb-card sb-doc-card">
          <div className="sb-je-meta">
            <span className="sb-info-label">{t('accounting.date')}</span><bdi dir="ltr">{formatDate(existingJE.date)}</bdi>
            <span className="sb-info-label">{t('accounting.source_type')}</span><span>{t(`jeOcean.src_${je.source_type}`, { defaultValue: je.source_type })}</span>
            {existingJE.description && <><span className="sb-info-label">{t('accounting.description')}</span><span>{existingJE.description}</span></>}
          </div>
          {je.reversal_of_id && <p className="sb-alert sb-alert-warn" style={{ fontWeight: 400, marginTop: 12 }}>{t('jeOcean.is_reversal')}</p>}
        </div>
        <div className="sb-card sb-doc-card sb-doc-lines">
          <div className="overflow-x-auto">
          <table className="w-full text-sm" style={{ minWidth: 520 }}>
            <thead>
              <tr>
                <th className="px-4 py-2 text-start font-medium">{t('accounting.code')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('accounting.description')}</th>
                <th className="px-4 py-2 text-end font-medium">{t('accounting.debit')}</th>
                <th className="px-4 py-2 text-end font-medium">{t('accounting.credit')}</th>
              </tr>
            </thead>
            <tbody>
              {(glLines as GeneralLedgerRow[]).map((gl) => (
                <tr key={gl.id} className="border-b border-border-subtle last:border-0">
                  <td className="px-4 py-2 font-mono text-xs"><bdi dir="ltr">{(gl as any).account_code}</bdi></td>
                  <td className="px-4 py-2 text-ink-secondary">{gl.description ?? '—'}</td>
                  <td className="px-4 py-2 text-end font-mono" dir="ltr">{gl.debit > 0 ? fmt(gl.debit) : ''}</td>
                  <td className="px-4 py-2 text-end font-mono" dir="ltr">{gl.credit > 0 ? fmt(gl.credit) : ''}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold" style={{ background: 'var(--sb-primary-soft)', color: 'var(--sb-primary-dark)' }}>
                <td colSpan={2} className="px-4 py-2 text-sm">{t('accounting.total')}</td>
                <td className="px-4 py-2 text-end font-mono" dir="ltr">{fmt(Number(existingJE.total_debit))}</td>
                <td className="px-4 py-2 text-end font-mono" dir="ltr">{fmt(Number(existingJE.total_credit))}</td>
              </tr>
            </tfoot>
          </table>
          </div>
        </div>
        {/* phase138 — who posted / reversed it, and when (screen only). */}
        <DocumentActivity kind="journal_entry" id={existingJE.id} />
      </div>
    );
  }

  // Create mode
  return (
    // Ocean Teal (UI v1.1): look only — same lines, balance check, party
    // warning, recurring schedule and posting.
    <div className="sb-ocean sb-docx sb-docx-edit" data-testid="je-edit-ocean">
      <div className="sb-card sb-doc-bar">
        <div className="sb-doc-bar-id">
          <BackButton to="/accounting/journal-entries" label={t('accounting.je_title')} confirm={confirmLeave} />
          <h1 className="sb-doc-bar-no">{editOf ? t('jeOcean.editing', { no: editOf.entry_number }) : t('accounting.new_je')}</h1>
        </div>
      </div>
      {editOf && <p className="sb-alert sb-alert-warn" style={{ fontWeight: 400 }}>{t('jeOcean.editing_hint', { no: editOf.entry_number })}</p>}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div className="sb-card sb-form sb-doc-card space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">{repeat ? t('accounting.start_date') : t('accounting.date')}</label>
              <Input type="date" value={date} onChange={(e) => { setDate(e.target.value); setDirty(true); }} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">{t('accounting.description')}</label>
              <Input value={description} onChange={(e) => { setDescription(e.target.value); setDirty(true); }} placeholder={t('accounting.description')} />
            </div>
          </div>

        </div>

        {/* Lines */}
        <div className="sb-card sb-doc-card sb-doc-lines">
          <div className="sb-doc-lines-head">
            <h2 className="sb-doc-card-title" style={{ margin: 0 }}>{t('jeOcean.lines')}</h2>
            <span className={`sb-pill ${isBalanced ? 'sb-pill-good' : totalDebit > 0 || totalCredit > 0 ? 'sb-pill-bad' : 'sb-pill-muted'}`} style={{ marginTop: 0 }}>
              {isBalanced ? t('jeOcean.balanced') : t('jeOcean.difference', { amount: fmt(Math.abs(totalDebit - totalCredit)) })}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: 820 }}>
              <thead>
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{t('accounting.code')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('accounting.party')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('accounting.line_desc')}</th>
                  <th className="px-3 py-2 text-end font-medium">{t('accounting.debit')}</th>
                  <th className="px-3 py-2 text-end font-medium">{t('accounting.credit')}</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line._key} className="border-b border-border-subtle last:border-0">
                    <td className="px-3 py-1.5 w-64">
                      {/* Phase 12.51 — pick the account by typing either
                           the code (e.g. "1100") or any part of the name
                           (e.g. "cash"). Sends the account_code to the
                           posting RPC unchanged. */}
                      <SearchableSelect
                        options={accountOpts}
                        value={line.account_code}
                        onChange={(v) => updateLine(line._key, 'account_code', v)}
                        placeholder={t('accounting.search_account') || 'Search account…'}
                        panelWidth={340}
                      />
                    </td>
                    {/* S5 — who this line belongs to. Required in practice on a
                        control account, optional everywhere else. */}
                    <td className="px-3 py-1.5 w-56">
                      <SearchableSelect
                        options={contactOpts}
                        value={line.contact_id ?? ''}
                        onChange={(v) => updateLine(line._key, 'contact_id', v)}
                        placeholder={
                          CONTROL_ACCOUNTS[line.account_code]
                            ? (t('accounting.party_required') || 'Choose a party…')
                            : (t('accounting.optional') || 'Optional')
                        }
                        panelWidth={300}
                        className={CONTROL_ACCOUNTS[line.account_code] && !line.contact_id
                          ? 'ring-1 ring-warning-500 rounded-input' : undefined}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <Input
                        value={line.description ?? ''}
                        onChange={(e) => updateLine(line._key, 'description', e.target.value)}
                        placeholder={t('accounting.optional')}
                      />
                    </td>
                    <td className="px-3 py-1.5 w-28">
                      <Input
                        type="number"
                        min="0"
                        step={moneyStep()}
                        value={line.debit || ''}
                        onChange={(e) => updateLine(line._key, 'debit', e.target.value)}
                        className="text-end"
                      />
                    </td>
                    <td className="px-3 py-1.5 w-28">
                      <Input
                        type="number"
                        min="0"
                        step={moneyStep()}
                        value={line.credit || ''}
                        onChange={(e) => updateLine(line._key, 'credit', e.target.value)}
                        className="text-end"
                      />
                    </td>
                    <td className="py-1.5 w-8">
                      {lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeLine(line._key)}
                          className="sb-doc-line-del"
                          aria-label={t('invOcean.remove_line')} title={t('invOcean.remove_line')}
                        >
                          <X size={15} aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: isBalanced ? 'var(--sb-primary-soft)' : 'var(--sb-danger-bg)' }}>
                  <td colSpan={3} className="px-3 py-2 text-sm font-semibold">{t('accounting.total')}</td>
                  <td dir="ltr" className={`px-3 py-2 text-end font-mono text-sm font-semibold ${isBalanced ? 'text-green-600' : 'text-red-500'}`}>
                    {fmt(totalDebit)}
                  </td>
                  <td dir="ltr" className={`px-3 py-2 text-end font-mono text-sm font-semibold ${isBalanced ? 'text-green-600' : 'text-red-500'}`}>
                    {fmt(totalCredit)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="sb-doc-add-line">
            <button type="button" onClick={addLine} className="sb-row-link text-brand-600">
              <Plus size={15} aria-hidden="true" /> {t('accounting.add_line')}
            </button>
          </div>
        </div>

        <div className="sb-card sb-form sb-doc-card space-y-3">

          {!isBalanced && totalDebit > 0 && (
            <p className="sb-alert sb-alert-danger" style={{ fontWeight: 400 }}>{t('accounting.unbalanced_hint')}</p>
          )}

          {/* S5 / phase209 — a line on a control account must name its party.
              Openings without a party belong on the Opening balances screen. */}
          {unattributed.length > 0 && (
            <p className="sb-alert sb-alert-danger" style={{ fontWeight: 400 }}>
              {t('accounting.party_warning', {
                accounts: [...new Set(unattributed.map(l => `${l.account_code} ${t(CONTROL_ACCOUNTS[l.account_code])}`))].join(', '),
              })}
            </p>
          )}

          {/* Recurring — one Post creates the whole schedule of entries. Not
              offered on an edit: an edit replaces exactly one entry. */}
          {!editOf && <div className="sb-hw-test">
            <label className="flex cursor-pointer select-none items-center gap-2">
              <input
                type="checkbox"
                checked={repeat}
                onChange={(e) => setRepeat(e.target.checked)}
                className="h-4 w-4"
                style={{ accentColor: 'var(--sb-primary)' }}
              />
              <Repeat size={16} aria-hidden="true" style={{ color: 'var(--sb-primary)' }} />
              <span className="text-sm font-semibold text-ink-primary">{t('accounting.repeat_entry')}</span>
            </label>

            {repeat && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-secondary">{t('accounting.repeat_every')}</label>
                  <div className="flex items-center gap-2">
                    {freq === 'days' && (
                      <Input
                        type="number" min="1" step="1"
                        value={everyN || ''}
                        onChange={(e) => setEveryN(Math.max(1, parseInt(e.target.value) || 1))}
                        className="w-20 text-end"
                      />
                    )}
                    <select
                      value={freq}
                      onChange={(e) => setFreq(e.target.value as RepeatFreq)}
                      className="rounded-input border border-border-strong bg-surface-subtle px-2 py-2 text-sm"
                    >
                      <option value="days">{t('accounting.freq_days')}</option>
                      <option value="weekly">{t('accounting.freq_weekly')}</option>
                      <option value="monthly">{t('accounting.freq_monthly')}</option>
                      <option value="yearly">{t('accounting.freq_yearly')}</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-secondary">{t('accounting.repeat_count')}</label>
                  <Input
                    type="number" min="1" max="120" step="1"
                    value={count || ''}
                    onChange={(e) => setCount(Math.max(1, Math.min(120, parseInt(e.target.value) || 1)))}
                    className="w-24 text-end"
                  />
                </div>
                <p className="pb-2 text-xs text-ink-tertiary">
                  {t('accounting.repeat_preview', { count: scheduleDates.length, first: scheduleDates[0], last: scheduleDates[scheduleDates.length - 1] })}
                </p>
              </div>
            )}
          </div>}

        </div>
        {error && <p className="sb-alert sb-alert-danger" role="alert">{error}</p>}
        {gate.modal}

        <div className="sb-card flex flex-wrap justify-end gap-2" style={{ padding: '12px 16px' }}>
          <Button type="button" variant="ghost" onClick={() => { if (confirmLeave()) navigate('/accounting/journal-entries'); }}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={postMutation.isPending}>
            <Send size={15} aria-hidden="true" /> {needsApproval ? t('apprOcean.submit') : repeat ? t('accounting.post_n_entries', { count: scheduleDates.length }) : t('accounting.post_je')}
          </Button>
        </div>
      </form>
    </div>
  );
}

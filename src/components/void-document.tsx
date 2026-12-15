/**
 * phase218 — Void button + dialog for posted stock documents and supplier
 * bills. The server decides (period lock, payments, goods already gone) and
 * says why; the refusal shows inside the dialog.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ban } from 'lucide-react';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';

interface Props {
  /** The document number, shown in the title. */
  number: string;
  /** What voiding this kind of document undoes, already translated. */
  hint: string;
  onVoid: (reason?: string) => Promise<void>;
  /** Query keys to refresh besides the books. */
  refresh: (string | undefined)[][];
}

export function VoidDocument({ number, hint, onVoid, refresh }: Props) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const invalidateBooks = useInvalidateBooks();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const run = useMutation({
    mutationFn: () => onVoid(reason.trim() || undefined),
    onSuccess: async () => {
      setOpen(false);
      await invalidateBooks();
      for (const key of refresh) void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ['document_activity'] });
    },
  });
  return (
    <>
      <Button variant="danger" size="sm" data-testid="void-open" onClick={() => { run.reset(); setReason(''); setOpen(true); }}>
        <Ban size={15} aria-hidden="true" /> {t('common.void')}
      </Button>
      <Modal size="dialog" open={open} onClose={() => setOpen(false)} title={t('voidDoc.title', { number })}>
        <div className="sb-ocean sb-form sb-modal-form" data-testid="void-dialog">
          <p className="sb-form-hint">{hint}</p>
          <Input label={t('common.void_reason')} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="void-reason" />
          {run.error && <p className="sb-alert sb-alert-danger" role="alert">{run.error.message}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" size="sm" disabled={run.isPending} data-testid="void-go" onClick={() => run.mutate()}>{t('common.void')}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** "Voided: wrong supplier" on a voided document. */
export function VoidedNote({ doc }: { doc: { status?: string | null; void_reason?: string | null } | null | undefined }) {
  const { t } = useTranslation();
  if (doc?.status !== 'void') return null;
  return (
    <p data-print-hide className="sb-info-note" data-testid="voided-note">
      {t('voidDoc.voided')}{doc.void_reason ? <>: <bdi>{doc.void_reason}</bdi></> : null}
    </p>
  );
}

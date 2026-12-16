/** Sign-offs or leaving documents of an exit (phase223): done, not needed, with a note. Works after the settlement too. */
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck, FileCheck2 } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { ExitItem } from '@/data/adapter';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Modal } from '@/ui/modal';

export function ExitItemsCard({ exitId, group, items, canWrite, onChanged }: {
  exitId: string; group: ExitItem['group']; items: ExitItem[]; canWrite: boolean; onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [noting, setNoting] = useState<ExitItem | null>(null);
  const [note, setNote] = useState('');
  const set = useMutation({
    mutationFn: (a: { key: string; state: ExitItem['state']; note?: string | null }) => getAdapter().payroll.setExitItem(exitId, a.key, a.state, a.note ?? null),
    onSuccess: () => { setNoting(null); onChanged(); },
  });
  const rows = items.filter((i) => i.group === group);
  const left = rows.filter((i) => i.state === 'pending').length;
  const Icon = group === 'clearance' ? ClipboardCheck : FileCheck2;
  return (
    <section className="sb-card sb-e360-card" data-testid={`exit-items-${group}`}>
      <p className="sb-e360-sec"><Icon size={16} aria-hidden="true" /> {t(`eosW.${group}`)}
        <span className={`sb-pill ${left ? 'sb-pill-warn' : 'sb-pill-good'}`}>{left ? t('eosW.items_left', { count: left }) : t('eosW.items_done')}</span>
      </p>
      {set.error && <p className="sb-alert sb-alert-danger" role="alert">{(set.error as Error).message}</p>}
      <ul className="sb-eosw-list">
        {rows.map((i) => (
          <li key={i.key} data-testid={`exit-item-${i.key}`} data-state={i.state}>
            <label className="sb-eosw-main sb-eosw-check">
              <input type="checkbox" checked={i.state !== 'pending'} disabled={!canWrite || set.isPending}
                onChange={(e) => set.mutate({ key: i.key, state: e.target.checked ? 'done' : 'pending' })} />
              <span>
                <span>{t(`eosW.it_${i.key}`)}</span>
                {i.state !== 'pending' && <small>{i.state === 'not_needed' && <>{t('eosW.not_needed')} · </>}{i.by_name && <>{i.by_name} · </>}<bdi dir="ltr">{i.at?.slice(0, 10)}</bdi>{i.note && <> · {i.note}</>}</small>}
              </span>
            </label>
            {canWrite && (
              <div className="sb-eosw-acts">
                {i.state === 'pending'
                  ? <button type="button" className="sb-e360-link" disabled={set.isPending} onClick={() => set.mutate({ key: i.key, state: 'not_needed' })}>{t('eosW.not_needed')}</button>
                  : <button type="button" className="sb-e360-link" onClick={() => { setNote(i.note ?? ''); setNoting(i); }}>{t('eosW.note')}</button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {noting && (
        <Modal open size="dialog" onClose={() => setNoting(null)} title={t(`eosW.it_${noting.key}`)}>
          <div className="sb-ocean flex flex-col gap-3">
            <Input label={t('eosW.note')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setNoting(null)}>{t('common.cancel')}</Button>
              <Button disabled={set.isPending} onClick={() => set.mutate({ key: noting.key, state: noting.state, note: note.trim() || null })}>{t('common.save')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

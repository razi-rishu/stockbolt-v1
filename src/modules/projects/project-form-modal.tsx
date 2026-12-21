import { errorText } from '@/lib/plain-error';
import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Select } from '@/ui/select';
import { Textarea } from '@/ui/textarea';
import { Modal } from '@/ui/modal';
import { FormErrorBanner } from '@/ui/form-error-banner';
import { useFormInvalidBanner } from '@/hooks/use-form-invalid-banner';
import { useArabicEnabled } from '@/hooks/use-arabic-enabled';
import type { ContactRow, ProjectRow, ProjectStatus } from '@/data/adapter';

import { moneyStep } from '@/lib/money';
export const PROJECT_STATUSES: ProjectStatus[] = ['planned', 'active', 'completed', 'cancelled'];
// Spelled out (not built from a prefix) so every key is a literal the
// translation-key test can find.
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  planned: 'projects.status_planned', active: 'projects.status_active',
  completed: 'projects.status_completed', cancelled: 'projects.status_cancelled',
};

const schema = z.object({
  name:              z.string().min(1),
  name_ar:           z.string(),
  contact_id:        z.string(),
  status:            z.enum(['planned', 'active', 'completed', 'cancelled']),
  estimated_revenue: z.coerce.number().min(0),
  estimated_cost:    z.coerce.number().min(0),
  start_date:        z.string(),
  end_date:          z.string(),
  notes:             z.string(),
});
type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  name: '', name_ar: '', contact_id: '', status: 'planned',
  estimated_revenue: 0, estimated_cost: 0, start_date: '', end_date: '', notes: '',
};

function toValues(row: ProjectRow): FormValues {
  return {
    name: row.name,
    name_ar: row.name_ar ?? '',
    contact_id: row.contact_id ?? '',
    status: row.status,
    estimated_revenue: Number(row.estimated_revenue ?? 0),
    estimated_cost: Number(row.estimated_cost ?? 0),
    start_date: row.start_date ?? '',
    end_date: row.end_date ?? '',
    notes: row.notes ?? '',
  };
}

interface ProjectFormModalProps {
  open: boolean;
  onClose: () => void;
  /** The project being edited; null adds a new one. */
  editing: ProjectRow | null;
  customers: ContactRow[];
}

/**
 * Add / edit a project — shared by the Projects list and the project page.
 *
 * Moved out of projects-list.tsx unchanged (2026-12) so both screens save the
 * same way. The estimates are the only stored numbers on a project; actual
 * revenue and cost are read from the ledger (AGENTS.md Rule 1).
 */
export function ProjectFormModal({ open, onClose, editing, customers }: ProjectFormModalProps) {
  const { t } = useTranslation();
  const arabicOn = useArabicEnabled();   // India companies: English only
  const { company_id } = useAuthStore();
  const qc = useQueryClient();

  const { onInvalid, bannerMessage, clearBanner } = useFormInvalidBanner('projects');
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema) as never,
    defaultValues: EMPTY,
  });

  // Load the record each time the modal opens, so a cancelled edit never
  // leaves stale values behind for the next one.
  useEffect(() => {
    if (open) { reset(editing ? toValues(editing) : EMPTY); clearBanner(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  const saveMutation = useMutation({
    meta: { success: 'toastOk.saved' },
    mutationFn: async (values: FormValues) => {
      // Empty strings are neither dates nor uuids — send NULL, or Postgres
      // rejects '' for a date column and for the contact foreign key.
      const base = {
        name: values.name,
        name_ar: values.name_ar || null,
        contact_id: values.contact_id || null,
        status: values.status,
        estimated_revenue: values.estimated_revenue,
        estimated_cost: values.estimated_cost,
        start_date: values.start_date || null,
        end_date: values.end_date || null,
        notes: values.notes || null,
      };
      if (editing) {
        await getAdapter().projects.update(editing.id, base);
      } else {
        // company_id is a UUID, never a name — AGENTS.md Rule 4.
        await getAdapter().projects.create({ ...base, company_id: company_id!, created_by: null });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects', company_id] });
      if (editing) qc.invalidateQueries({ queryKey: ['project', editing.id] });
      qc.invalidateQueries({ queryKey: ['report_project_profitability', company_id] });
      onClose();
    },
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('projects.edit') : t('projects.add')}>
      <form
        onSubmit={handleSubmit((v) => { clearBanner(); return saveMutation.mutateAsync(v); }, onInvalid)}
        className="sb-ocean sb-modal-form flex flex-col gap-4"
      >
        <FormErrorBanner message={bannerMessage} onDismiss={clearBanner} />
        <Input label={t('projects.name')} required error={errors.name?.message ? t('projOcean.required') : undefined} {...register('name')} />
        {arabicOn && (
          <Input label={t('projects.name_ar')} dir="rtl" {...register('name_ar')} />
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t('projects.customer')}
            options={[
              { value: '', label: t('projects.no_customer') },
              ...customers.map(c => ({ value: c.id, label: c.name })),
            ]}
            {...register('contact_id')}
          />
          <Select
            label={t('projects.status')}
            options={PROJECT_STATUSES.map(s => ({ value: s, label: t(PROJECT_STATUS_LABEL[s]) }))}
            {...register('status')}
          />
        </div>

        {/* The budget, and the only stored numbers on a project. Actuals are
            never stored — they are read back from the ledger. */}
        <div className="grid grid-cols-2 gap-4">
          <Input
            label={t('projects.est_revenue')}
            type="number" step={moneyStep()} dir="ltr"
            error={errors.estimated_revenue?.message}
            {...register('estimated_revenue')}
          />
          <Input
            label={t('projects.est_cost')}
            type="number" step={moneyStep()} dir="ltr"
            error={errors.estimated_cost?.message}
            {...register('estimated_cost')}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Input label={t('projects.start_date')} type="date" {...register('start_date')} />
          <Input label={t('projects.end_date')} type="date" {...register('end_date')} />
        </div>

        <Textarea label={t('projects.notes')} rows={2} {...register('notes')} />

        {saveMutation.error && (
          <p className="sb-alert sb-alert-danger" role="alert">{errorText(saveMutation.error)}</p>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={isSubmitting}>{t('common.save')}</Button>
        </div>
      </form>
    </Modal>
  );
}
